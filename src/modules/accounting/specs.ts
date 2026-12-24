import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import type { JournalCode } from "@/generated/prisma/client";

export const JOURNALS = ["VT", "HA", "CA", "BQ", "OD", "AN"] as const;
const isoDate = z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().transform((v) => new Date(`${v}T00:00:00Z`)).optional());
const label = (j: unknown, locale = "fr") => ((j as Record<string, string>)[locale] ?? (j as Record<string, string>).fr);

export const ENTRIES_PAGE_SIZE = 30;
const listInput = z.object({
  journal: z.preprocess((v) => (v === "" ? undefined : v), z.enum(JOURNALS).optional()),
  from: isoDate, to: isoDate,
  page: z.coerce.number().int().min(1).default(1),
});
export type EntryRow = {
  id: string; journal: JournalCode; number: string; date: Date; label: string; sourceType: string; sourceId: string;
  lines: { account: string; accountLabel: Record<string, string>; label: string; debit: string; credit: string }[];
};
/** Livre-journal: entries in order, with their lines (law 9-88 art. 1 and 3). */
export const listEntriesSpec: ActionSpec<z.infer<typeof listInput>, { total: number; pageSize: number; rows: EntryRow[] }> = {
  permission: "accounting.entries.view", module: "accounting", input: listInput,
  handler: async ({ input, tx }) => {
    const where = {
      ...(input.journal ? { journal: input.journal } : {}),
      ...(input.from || input.to ? { date: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } : {}),
    };
    const total = await tx.journalEntry.count({ where });
    const entries = await tx.journalEntry.findMany({
      where, orderBy: [{ date: "desc" }, { number: "desc" }], skip: (input.page - 1) * ENTRIES_PAGE_SIZE, take: ENTRIES_PAGE_SIZE,
      include: { lines: { orderBy: { position: "asc" }, include: { account: true } } },
    });
    return {
      total, pageSize: ENTRIES_PAGE_SIZE,
      rows: entries.map((e) => ({
        id: e.id, journal: e.journal, number: e.number, date: e.date, label: e.label, sourceType: e.sourceType, sourceId: e.sourceId,
        lines: e.lines.map((l) => ({ account: l.accountCode, accountLabel: l.account.label as Record<string, string>, label: l.label, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2) })),
      })),
    };
  },
};

const balanceInput = z.object({ from: isoDate, to: isoDate });
export type BalanceRow = { code: string; label: Record<string, string>; debit: string; credit: string; balanceDebit: string; balanceCredit: string };
/** Trial balance (balance générale) over a period: movements and balance per account. */
export const getTrialBalanceSpec: ActionSpec<z.infer<typeof balanceInput>, { rows: BalanceRow[]; totalDebit: string; totalCredit: string }> = {
  permission: "accounting.entries.view", module: "accounting", input: balanceInput,
  handler: async ({ input, tx }) => {
    const dateFilter = input.from || input.to ? { entry: { date: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } } : {};
    const sums = await tx.journalLine.groupBy({ by: ["accountCode"], where: dateFilter, _sum: { debit: true, credit: true }, orderBy: { accountCode: "asc" } });
    const accounts = new Map((await tx.ledgerAccount.findMany()).map((a) => [a.code, a.label as Record<string, string>]));
    let td = new Decimal(0), tc = new Decimal(0);
    const rows = sums.map((s) => {
      const d = new Decimal(s._sum.debit?.toString() ?? 0), c = new Decimal(s._sum.credit?.toString() ?? 0);
      td = td.plus(d); tc = tc.plus(c);
      const b = d.minus(c);
      return { code: s.accountCode, label: accounts.get(s.accountCode) ?? { fr: s.accountCode }, debit: d.toFixed(2), credit: c.toFixed(2), balanceDebit: b.gt(0) ? b.toFixed(2) : "0.00", balanceCredit: b.lt(0) ? b.neg().toFixed(2) : "0.00" };
    });
    return { rows, totalDebit: td.toFixed(2), totalCredit: tc.toFixed(2) };
  },
};

const exportInput = balanceInput.extend({ journal: z.preprocess((v) => (v === "" ? undefined : v), z.enum(JOURNALS).optional()) });
export const ENTRY_EXPORT_HEADER = ["Journal", "Numéro", "Date", "Compte", "Intitulé du compte", "Code tiers", "Tiers", "Libellé", "Débit", "Crédit", "Lettrage"];
export type EntryExportRow = [string, string, string, string, string, string, string, string, number, number, string];

/** Journal for the accountant: one row per entry line, with the third party (customer or supplier) and the lettering code. */
export const exportEntriesSpec: ActionSpec<z.infer<typeof exportInput>, EntryExportRow[]> = {
  permission: "accounting.entries.export", module: "accounting", input: exportInput,
  handler: async ({ input, tx }) => {
    const where = {
      ...(input.journal ? { journal: input.journal } : {}),
      ...(input.from || input.to ? { date: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } : {}),
    };
    const entries = await tx.journalEntry.findMany({
      where, orderBy: [{ date: "asc" }, { number: "asc" }],
      include: { lines: { orderBy: { position: "asc" }, include: { account: true, lettering: { include: { lettering: { select: { code: true } } } } } } },
    });
    const custIds = [...new Set(entries.flatMap((e) => e.lines.map((l) => l.customerId)).filter((v): v is string => !!v))];
    const supIds = [...new Set(entries.flatMap((e) => e.lines.map((l) => l.supplierId)).filter((v): v is string => !!v))];
    const parties = new Map<string, { code: string | null; name: string }>([
      ...(await tx.customer.findMany({ where: { id: { in: custIds } }, select: { id: true, code: true, name: true } })).map((c) => [c.id, c] as const),
      ...(await tx.supplier.findMany({ where: { id: { in: supIds } }, select: { id: true, code: true, name: true } })).map((c) => [c.id, c] as const),
    ]);
    const rows: EntryExportRow[] = [];
    for (const e of entries) for (const l of e.lines) {
      const party = parties.get(l.customerId ?? l.supplierId ?? "");
      rows.push([e.journal, e.number, e.date.toISOString().slice(0, 10), l.accountCode, label(l.account.label), party?.code ?? "", party?.name ?? "", l.label, Number(l.debit.toFixed(2)), Number(l.credit.toFixed(2)), l.lettering?.lettering.code ?? ""]);
    }
    return rows;
  },
};
