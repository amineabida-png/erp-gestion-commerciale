import { z } from "zod";
import type { Tx } from "@/platform/db/tenant";
import type { ActionSpec } from "@/platform/actions/define-action";
import { TIMEZONE } from "@/platform/i18n/format";

export type ApplicableRate = { id: string; code: string; ratePercent: string; label: Record<string, string>; status: "UNVERIFIED" | "VALIDATED" | "RETIRED"; sourceRef: string | null };

const inForce = (date: Date) => ({
  status: { not: "RETIRED" as const },
  effectiveFrom: { lte: date },
  OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }],
});

/** VAT rules in force on `date` (DATE columns: compare at UTC midnight of the calendar day). */
export async function getApplicableVatRates(tx: Tx, date: Date): Promise<ApplicableRate[]> {
  const rows = await tx.taxRule.findMany({ where: { kind: "VAT", ...inForce(date) }, orderBy: { ratePercent: "desc" } });
  return rows.map((r) => ({ id: r.id, code: r.code, ratePercent: r.ratePercent.toFixed(2), label: r.label as Record<string, string>, status: r.status, sourceRef: r.sourceRef }));
}

/** Cash stamp duty rule in force on `date` (CGI art. 252-I-B), or null when the referential has none. */
export async function getCashStampRule(tx: Tx, date: Date): Promise<{ ratePercent: string; status: "UNVERIFIED" | "VALIDATED" | "RETIRED" } | null> {
  const r = await tx.stampDutyRule.findFirst({ where: { code: "STAMP_CASH", appliesTo: "CASH_PAYMENT", ...inForce(date) }, orderBy: { effectiveFrom: "desc" } });
  return r ? { ratePercent: r.ratePercent.toFixed(2), status: r.status } : null;
}

/** Today's calendar date in Casablanca, as a UTC-midnight Date (matches @db.Date columns). */
export function casablancaToday(now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${ymd}T00:00:00Z`);
}

export const listTaxesSpec: ActionSpec<Record<string, never>, {
  date: Date;
  vat: ApplicableRate[];
  stamp: { id: string; code: string; ratePercent: string; appliesTo: string; status: string; sourceRef: string | null }[];
  mentions: { key: string; appliesTo: string; required: boolean; status: string }[];
  anyUnverified: boolean;
}> = {
  permission: "settings.taxes.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const date = casablancaToday();
    // Sequential: one transaction = one connection.
    const vat = await getApplicableVatRates(tx, date);
    const stampRows = await tx.stampDutyRule.findMany({ where: inForce(date), orderBy: { code: "asc" } });
    const mentions = await tx.invoiceMentionRule.findMany({ where: { status: { not: "RETIRED" } }, orderBy: [{ appliesTo: "asc" }, { key: "asc" }] });
    const stamp = stampRows.map((s) => ({ id: s.id, code: s.code, ratePercent: s.ratePercent.toFixed(2), appliesTo: s.appliesTo, status: s.status, sourceRef: s.sourceRef }));
    const anyUnverified = [...vat, ...stamp, ...mentions].some((r) => r.status === "UNVERIFIED");
    return { date, vat, stamp, mentions: mentions.map((m) => ({ key: m.key, appliesTo: m.appliesTo, required: m.required, status: m.status })), anyUnverified };
  },
};
