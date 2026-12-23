import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import type { JournalCode } from "@/generated/prisma/client";

const isoDate = z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().transform((v) => new Date(`${v}T00:00:00Z`)).optional());
const opt = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());

export type AccountRow = { code: string; label: Record<string, string>; postable: boolean };
const accountsInput = z.object({ q: opt(z.string().trim().max(80)), cls: opt(z.string().regex(/^[1-7]$/)) });
/**
 * Plan comptable (CGNC) : rubriques (2 chiffres), postes (3), comptes (4) et sous-comptes (5 et plus).
 * Seuls les comptes à 4 chiffres ou plus reçoivent des écritures.
 */
export const listAccountsSpec: ActionSpec<z.infer<typeof accountsInput>, AccountRow[]> = {
  permission: "accounting.entries.view", module: "accounting", input: accountsInput,
  handler: async ({ input, tx }) => {
    const rows = await tx.ledgerAccount.findMany({ where: input.cls ? { code: { startsWith: input.cls } } : {}, orderBy: { code: "asc" } });
    const q = input.q?.toLowerCase();
    return rows
      .map((a) => ({ code: a.code, label: a.label as Record<string, string>, postable: a.code.length >= 4 }))
      .filter((a) => !q || a.code.startsWith(q) || Object.values(a.label).some((l) => l.toLowerCase().includes(q)));
  },
};

export type LedgerLine = {
  id: string; entryId: string; journal: JournalCode; number: string; date: Date; label: string; sourceType: string; sourceId: string;
  account: string; debit: string; credit: string; balance: string; lettering: string | null; third: string | null;
};
const ledgerInput = z.object({
  account: z.string().trim().regex(/^\d{2,6}$/, { message: "errors.account_unknown" }),
  from: isoDate, to: isoDate,
  customerId: opt(z.uuid()), supplierId: opt(z.uuid()),
});
export const LEDGER_MAX_LINES = 2000;
/** Grand livre d'un compte (ou de tous les comptes d'un préfixe) : report à nouveau, lignes de la période et solde progressif. */
export const getGeneralLedgerSpec: ActionSpec<z.infer<typeof ledgerInput>, { account: AccountRow | null; opening: string; lines: LedgerLine[]; totalDebit: string; totalCredit: string; closing: string; truncated: boolean }> = {
  permission: "accounting.entries.view", module: "accounting", input: ledgerInput,
  handler: async ({ input, tx }) => {
    if (input.from && input.to && input.to < input.from) throw new ActionError("VALIDATION", "errors.endBeforeStart", { to: ["errors.endBeforeStart"] });
    const acc = await tx.ledgerAccount.findUnique({ where: { code: input.account } });
    const third = { ...(input.customerId ? { customerId: input.customerId } : {}), ...(input.supplierId ? { supplierId: input.supplierId } : {}) };
    const base = { accountCode: { startsWith: input.account }, ...third };
    let opening = new Decimal(0);
    if (input.from) {
      const o = await tx.journalLine.aggregate({ where: { ...base, entry: { date: { lt: input.from } } }, _sum: { debit: true, credit: true } });
      opening = new Decimal(o._sum.debit?.toString() ?? 0).minus(o._sum.credit?.toString() ?? 0);
    }
    const rows = await tx.journalLine.findMany({
      where: { ...base, entry: { date: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } },
      include: { entry: true, lettering: { include: { lettering: { select: { code: true } } } } },
      orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }, { position: "asc" }],
      take: LEDGER_MAX_LINES + 1,
    });
    const truncated = rows.length > LEDGER_MAX_LINES;
    const kept = rows.slice(0, LEDGER_MAX_LINES);
    const customerIds = [...new Set(kept.map((r) => r.customerId).filter(Boolean))] as string[];
    const supplierIds = [...new Set(kept.map((r) => r.supplierId).filter(Boolean))] as string[];
    const names = new Map<string, string>([
      ...(await tx.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })).map((c) => [c.id, c.name] as [string, string]),
      ...(await tx.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true } })).map((c) => [c.id, c.name] as [string, string]),
    ]);
    let bal = opening, td = new Decimal(0), tc = new Decimal(0);
    const lines = kept.map((l) => {
      td = td.plus(l.debit.toString()); tc = tc.plus(l.credit.toString());
      bal = bal.plus(l.debit.toString()).minus(l.credit.toString());
      return {
        id: l.id, entryId: l.entryId, journal: l.entry.journal, number: l.entry.number, date: l.entry.date, label: l.label, sourceType: l.entry.sourceType, sourceId: l.entry.sourceId,
        account: l.accountCode, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2), balance: bal.toFixed(2), lettering: l.lettering?.lettering.code ?? null,
        third: names.get(l.customerId ?? l.supplierId ?? "") ?? null,
      };
    });
    return {
      account: acc ? { code: acc.code, label: acc.label as Record<string, string>, postable: acc.code.length >= 4 } : null,
      opening: opening.toFixed(2), lines, totalDebit: td.toFixed(2), totalCredit: tc.toFixed(2), closing: bal.toFixed(2), truncated,
    };
  },
};

export type ThirdParty = { id: string; name: string; code: string };
/** Clients et fournisseurs (nom et code) pour les comptes de tiers 342x et 441x : saisie, grand livre et lettrage. */
export const listThirdPartiesSpec: ActionSpec<Record<string, never>, { customers: ThirdParty[]; suppliers: ThirdParty[] }> = {
  permission: "accounting.entries.view", module: "accounting", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => ({
    customers: await tx.customer.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: "asc" }, take: 5000 }),
    suppliers: await tx.supplier.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: "asc" }, take: 5000 }),
  }),
};
