import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { parseBankCsv } from "./bank-csv";

// Rapprochement bancaire du compte 5141 (Banques) : le relevé importé est pointé ligne à ligne avec les lignes
// d'écriture du compte. Un crédit du relevé (entrée d'argent) correspond à un débit du 5141, et inversement.

export const BANK_ACCOUNT = "5141";
/** Écart de dates accepté par le pointage automatique (remise de chèque, virement reçu le lendemain…). */
export const AUTO_MATCH_DAYS = 7;
const DAY = 86_400_000;
const opt = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());

/** Pointe chaque ligne non pointée du relevé avec une ligne 5141 libre de même montant, la plus proche en date. */
async function autoMatch(tx: Tx, statementId: string): Promise<number> {
  const lines = await tx.bankStatementLine.findMany({ where: { statementId, journalLineId: null }, orderBy: { position: "asc" } });
  if (!lines.length) return 0;
  const min = new Date(Math.min(...lines.map((l) => l.date.getTime())) - AUTO_MATCH_DAYS * DAY);
  const max = new Date(Math.max(...lines.map((l) => l.date.getTime())) + AUTO_MATCH_DAYS * DAY);
  const book = await tx.journalLine.findMany({
    where: { accountCode: BANK_ACCOUNT, bankLine: null, entry: { date: { gte: min, lte: max } } },
    include: { entry: { select: { date: true } } },
  });
  const used = new Set<string>();
  let n = 0;
  for (const l of lines) {
    const amt = new Decimal(l.amount.toString());
    const candidates = book.filter((b) => !used.has(b.id)
      && (amt.gt(0) ? new Decimal(b.debit.toString()).equals(amt) : new Decimal(b.credit.toString()).equals(amt.neg()))
      && Math.abs(b.entry.date.getTime() - l.date.getTime()) <= AUTO_MATCH_DAYS * DAY);
    if (!candidates.length) continue;
    candidates.sort((a, b) => Math.abs(a.entry.date.getTime() - l.date.getTime()) - Math.abs(b.entry.date.getTime() - l.date.getTime()));
    used.add(candidates[0].id);
    await tx.bankStatementLine.update({ where: { id: l.id }, data: { journalLineId: candidates[0].id, matchedAt: new Date() } });
    n++;
  }
  return n;
}

const importInput = z.object({
  fileName: z.string().trim().min(1).max(200),
  content: z.string().min(1).max(1_000_000, { message: "errors.bank_csv_too_big" }),
  endBalance: opt(z.preprocess((v) => (typeof v === "string" ? v.replace(/\s/g, "").replace(",", ".") : v), z.string().regex(/^-?\d{1,12}(\.\d{1,2})?$/, { message: "errors.amount_format" }))),
});
export const importBankStatementSpec: ActionSpec<z.infer<typeof importInput>, { id: string; lines: number; matched: number }> = {
  permission: "accounting.bank.create", module: "accounting", input: importInput,
  handler: async ({ ctx, input, tx }) => {
    const parsed = parseBankCsv(input.content);
    if (parsed.errors.length) {
      const e = parsed.errors[0];
      throw new ActionError("VALIDATION", e.key, { file: [e.key] });
    }
    if (!parsed.lines.length) throw new ActionError("VALIDATION", "errors.bank_csv_empty", { file: ["errors.bank_csv_empty"] });
    const dates = parsed.lines.map((l) => l.date).sort();
    const st = await tx.bankStatement.create({
      data: {
        tenantId: ctx.tenantId, accountCode: BANK_ACCOUNT, fileName: input.fileName,
        startDate: new Date(`${dates[0]}T00:00:00Z`), endDate: new Date(`${dates[dates.length - 1]}T00:00:00Z`),
        endBalance: input.endBalance ?? null, createdById: ctx.membershipId || null,
      },
    });
    await tx.bankStatementLine.createMany({
      data: parsed.lines.map((l, i) => ({ tenantId: ctx.tenantId, statementId: st.id, position: i + 1, date: new Date(`${l.date}T00:00:00Z`), label: l.label, reference: l.reference, amount: l.amount })),
    });
    const matched = await autoMatch(tx, st.id);
    await recordAudit(tx, ctx, { action: "bank_statement.import", entity: "bank_statement", entityId: st.id, after: { fileName: input.fileName, lines: parsed.lines.length, matched } });
    return { id: st.id, lines: parsed.lines.length, matched };
  },
};

export type StatementRow = { id: string; fileName: string; startDate: Date; endDate: Date; lines: number; matched: number; createdAt: Date };
export const listBankStatementsSpec: ActionSpec<Record<string, never>, StatementRow[]> = {
  permission: "accounting.bank.view", module: "accounting", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const rows = await tx.bankStatement.findMany({ orderBy: [{ endDate: "desc" }, { createdAt: "desc" }], include: { lines: { select: { journalLineId: true } } }, take: 200 });
    return rows.map((s) => ({ id: s.id, fileName: s.fileName, startDate: s.startDate, endDate: s.endDate, lines: s.lines.length, matched: s.lines.filter((l) => l.journalLineId).length, createdAt: s.createdAt }));
  },
};

export type BookLine = { id: string; date: Date; number: string; label: string; amount: string };
export type StatementDetail = {
  id: string; fileName: string; startDate: Date; endDate: Date; endBalance: string | null;
  lines: { id: string; position: number; date: Date; label: string; reference: string | null; amount: string; match: BookLine | null }[];
  /** Lignes 5141 non pointées jusqu'à la fin du relevé (candidates au pointage manuel). */
  unmatchedBook: BookLine[];
  reconciliation: { bookBalance: string; bookNotOnStatement: string; statementNotInBook: string; computedBankBalance: string; difference: string | null };
};
const idInput = z.object({ id: z.uuid() });
const bookLine = (l: { id: string; debit: Decimal.Value | { toString(): string }; credit: { toString(): string }; label: string; entry: { date: Date; number: string } }): BookLine => ({
  id: l.id, date: l.entry.date, number: l.entry.number, label: l.label, amount: new Decimal(l.debit.toString()).minus(l.credit.toString()).toFixed(2),
});
/**
 * Relevé et état de rapprochement à sa date de fin : solde comptable du 5141, moins les écritures pas encore passées
 * en banque, plus les opérations du relevé pas encore comptabilisées = solde bancaire calculé (comparé au solde saisi).
 */
export const getBankStatementSpec: ActionSpec<z.infer<typeof idInput>, StatementDetail> = {
  permission: "accounting.bank.view", module: "accounting", input: idInput,
  handler: async ({ input, tx }) => {
    const st = await tx.bankStatement.findUnique({
      where: { id: input.id },
      include: { lines: { orderBy: { position: "asc" }, include: { journalLine: { include: { entry: { select: { date: true, number: true } } } } } } },
    });
    if (!st) throw new ActionError("NOT_FOUND", "errors.notFound");
    const book = await tx.journalLine.findMany({
      where: { accountCode: BANK_ACCOUNT, entry: { date: { lte: st.endDate } } },
      include: { entry: { select: { date: true, number: true } }, bankLine: { select: { id: true } } },
      orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }],
    });
    const bookBalance = book.reduce((a, l) => a.plus(l.debit.toString()).minus(l.credit.toString()), new Decimal(0));
    const unmatched = book.filter((l) => !l.bankLine);
    const bookNotOnStatement = unmatched.reduce((a, l) => a.plus(l.debit.toString()).minus(l.credit.toString()), new Decimal(0));
    const statementNotInBook = st.lines.filter((l) => !l.journalLineId).reduce((a, l) => a.plus(l.amount.toString()), new Decimal(0));
    const computed = bookBalance.minus(bookNotOnStatement).plus(statementNotInBook);
    return {
      id: st.id, fileName: st.fileName, startDate: st.startDate, endDate: st.endDate, endBalance: st.endBalance?.toFixed(2) ?? null,
      lines: st.lines.map((l) => ({ id: l.id, position: l.position, date: l.date, label: l.label, reference: l.reference, amount: l.amount.toFixed(2), match: l.journalLine ? bookLine(l.journalLine) : null })),
      unmatchedBook: unmatched.slice(-500).map(bookLine),
      reconciliation: {
        bookBalance: bookBalance.toFixed(2), bookNotOnStatement: bookNotOnStatement.toFixed(2), statementNotInBook: statementNotInBook.toFixed(2),
        computedBankBalance: computed.toFixed(2), difference: st.endBalance ? computed.minus(st.endBalance.toString()).toFixed(2) : null,
      },
    };
  },
};

const matchInput = z.object({ bankLineId: z.uuid(), journalLineId: z.uuid() });
export const matchBankLineSpec: ActionSpec<z.infer<typeof matchInput>, { id: string }> = {
  permission: "accounting.bank.update", module: "accounting", input: matchInput,
  handler: async ({ ctx, input, tx }) => {
    const b = await tx.bankStatementLine.findUnique({ where: { id: input.bankLineId } });
    const j = await tx.journalLine.findUnique({ where: { id: input.journalLineId }, include: { bankLine: true } });
    if (!b || !j) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (b.journalLineId || j.bankLine) throw new ActionError("CONFLICT", "errors.bank_already_matched");
    if (j.accountCode !== BANK_ACCOUNT) throw new ActionError("CONFLICT", "errors.bank_wrong_account");
    const bookAmount = new Decimal(j.debit.toString()).minus(j.credit.toString());
    if (!bookAmount.equals(b.amount.toString())) throw new ActionError("CONFLICT", "errors.bank_amount_mismatch");
    await tx.bankStatementLine.update({ where: { id: b.id }, data: { journalLineId: j.id, matchedAt: new Date() } });
    await recordAudit(tx, ctx, { action: "bank_statement.match", entity: "bank_statement_line", entityId: b.id, after: { journalLineId: j.id } });
    return { id: b.id };
  },
};

const unmatchInput = z.object({ bankLineId: z.uuid() });
export const unmatchBankLineSpec: ActionSpec<z.infer<typeof unmatchInput>, { id: string }> = {
  permission: "accounting.bank.update", module: "accounting", input: unmatchInput,
  handler: async ({ ctx, input, tx }) => {
    const b = await tx.bankStatementLine.findUnique({ where: { id: input.bankLineId } });
    if (!b) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (!b.journalLineId) return { id: b.id };
    await tx.bankStatementLine.update({ where: { id: b.id }, data: { journalLineId: null, matchedAt: null } });
    await recordAudit(tx, ctx, { action: "bank_statement.unmatch", entity: "bank_statement_line", entityId: b.id, before: { journalLineId: b.journalLineId } });
    return { id: b.id };
  },
};

export const autoMatchStatementSpec: ActionSpec<z.infer<typeof idInput>, { matched: number }> = {
  permission: "accounting.bank.update", module: "accounting", input: idInput,
  handler: async ({ input, tx }) => {
    if (!(await tx.bankStatement.findUnique({ where: { id: input.id }, select: { id: true } }))) throw new ActionError("NOT_FOUND", "errors.notFound");
    return { matched: await autoMatch(tx, input.id) };
  },
};
