import { randomUUID } from "node:crypto";
import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { casablancaToday } from "@/platform/fiscal/rates";
import { postEntry, type EntryLine } from "./posting";

// Vague B : saisie manuelle d'écritures (plan validé par le propriétaire le 23/12/2026). Une écriture saisie ne se
// modifie jamais (loi 9-88 art. 22) : une erreur se corrige par une contre-passation, elle aussi numérotée.

/** Journaux ouverts à la saisie ; AN (à-nouveaux) est réservé à la clôture. */
export const MANUAL_JOURNALS = ["OD", "BQ", "CA", "VT", "HA"] as const;
export const MANUAL_SOURCE = "MANUAL";
export const REVERSAL_SOURCE = "MANUAL_REVERSAL";

const isoDate = z.iso.date().transform((v) => new Date(`${v}T00:00:00Z`));
const amount = z.preprocess(
  (v) => (typeof v === "string" ? v.replace(/\s/g, "").replace(",", ".") : v),
  z.union([z.literal(""), z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, { message: "errors.amount_format" })]),
);
const opt = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());
const lineInput = z.object({
  account: z.string().trim().regex(/^\d{4,6}$/, { message: "errors.account_unknown" }),
  label: opt(z.string().trim().max(200)),
  debit: amount.default(""),
  credit: amount.default(""),
  customerId: opt(z.uuid()),
  supplierId: opt(z.uuid()),
});
const manualInput = z.object({
  journal: z.enum(MANUAL_JOURNALS),
  date: isoDate,
  label: z.string().trim().min(1).max(200),
  lines: z.array(lineInput).min(2).max(200),
});

/** Comptes de tiers : un client sur un compte 342x, un fournisseur sur un compte 441x. */
export const isCustomerAccount = (code: string) => code.startsWith("342");
export const isSupplierAccount = (code: string) => code.startsWith("441");

export const createManualEntrySpec: ActionSpec<z.infer<typeof manualInput>, { id: string; number: string }> = {
  permission: "accounting.entries.create", module: "accounting", input: manualInput,
  handler: async ({ ctx, input, tx }) => {
    const codes = [...new Set(input.lines.map((l) => l.account))];
    const known = new Set((await tx.ledgerAccount.findMany({ where: { code: { in: codes } }, select: { code: true } })).map((a) => a.code));
    const lineErrors: Record<string, string[]> = {};
    let debit = new Decimal(0), credit = new Decimal(0);
    const lines: EntryLine[] = [];
    for (const [i, l] of input.lines.entries()) {
      const d = new Decimal(l.debit || 0), c = new Decimal(l.credit || 0);
      if (!known.has(l.account)) lineErrors[`lines.${i}.account`] = ["errors.account_unknown"];
      else if (d.isZero() === c.isZero()) lineErrors[`lines.${i}.debit`] = ["errors.entry_line_one_side"];
      else if (l.customerId && !isCustomerAccount(l.account)) lineErrors[`lines.${i}.customerId`] = ["errors.entry_third_party_account"];
      else if (l.supplierId && !isSupplierAccount(l.account)) lineErrors[`lines.${i}.supplierId`] = ["errors.entry_third_party_account"];
      debit = debit.plus(d); credit = credit.plus(c);
      lines.push({ account: l.account, label: l.label || input.label, debit: d, credit: c, customerId: l.customerId ?? null, supplierId: l.supplierId ?? null });
    }
    if (Object.keys(lineErrors).length) throw new ActionError("VALIDATION", "errors.validation", lineErrors);
    if (!debit.equals(credit)) throw new ActionError("VALIDATION", "errors.entry_unbalanced", { lines: ["errors.entry_unbalanced"] });
    const customers = [...new Set(lines.map((l) => l.customerId).filter(Boolean))] as string[];
    const suppliers = [...new Set(lines.map((l) => l.supplierId).filter(Boolean))] as string[];
    if (customers.length && (await tx.customer.count({ where: { id: { in: customers } } })) !== customers.length) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (suppliers.length && (await tx.supplier.count({ where: { id: { in: suppliers } } })) !== suppliers.length) throw new ActionError("NOT_FOUND", "errors.notFound");
    const entry = await postEntry(tx, { tenantId: ctx.tenantId, journal: input.journal, date: input.date, label: input.label, sourceType: MANUAL_SOURCE, sourceId: randomUUID(), lines });
    await recordAudit(tx, ctx, { action: "journal_entry.create", entity: "journal_entry", entityId: entry.id, after: { journal: input.journal, number: entry.number, total: debit.toFixed(2) } });
    return entry;
  },
};

const reverseInput = z.object({ id: z.uuid(), date: opt(isoDate) });
/** Contre-passation d'une écriture saisie : lignes inversées, même journal, datée du jour (ou de la date choisie). */
export const reverseManualEntrySpec: ActionSpec<z.infer<typeof reverseInput>, { id: string; number: string }> = {
  permission: "accounting.entries.create", module: "accounting", input: reverseInput,
  handler: async ({ ctx, input, tx }) => {
    const e = await tx.journalEntry.findUnique({ where: { id: input.id }, include: { lines: { orderBy: { position: "asc" } } } });
    if (!e) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (e.sourceType !== MANUAL_SOURCE) throw new ActionError("CONFLICT", "errors.entry_not_reversible");
    if (await tx.journalEntry.findFirst({ where: { sourceType: REVERSAL_SOURCE, sourceId: e.id }, select: { id: true } })) throw new ActionError("CONFLICT", "errors.entry_already_reversed");
    const date = input.date ?? casablancaToday();
    if (date < e.date) throw new ActionError("VALIDATION", "errors.reversal_before_entry", { date: ["errors.reversal_before_entry"] });
    const label = `Contre-passation ${e.number}`;
    const lines: EntryLine[] = e.lines.map((l) => ({ account: l.accountCode, label: `${label} — ${l.label}`, debit: l.credit.toString(), credit: l.debit.toString(), customerId: l.customerId, supplierId: l.supplierId }));
    const entry = await postEntry(tx, { tenantId: ctx.tenantId, journal: e.journal, date, label, sourceType: REVERSAL_SOURCE, sourceId: e.id, lines });
    await recordAudit(tx, ctx, { action: "journal_entry.reverse", entity: "journal_entry", entityId: e.id, after: { reversal: entry.number } });
    return entry;
  },
};
