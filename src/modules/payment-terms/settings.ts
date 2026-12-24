import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { madAmountSchema } from "@/lib/money";
import { normalizeDigits } from "@/lib/morocco/identifiers";
import { casablancaToday } from "@/platform/fiscal/rates";
import { LEGAL_MAX_CONVENTION_DAYS, SECTOR_DECREE_MAX_DAYS, bracketOf, certifierOf, maxConventionDays, type Bracket } from "./law";

// Loi 69-21 : settings of the company (BO n° 7204 du 15/06/2023). The annual turnover decides whether the company is
// subject (art. 78-1: not under 2 000 000 DH HT), the fine (art. 78-3) and the quarterly declaration (art. 78-4).
// A sector decree (art. 78-2 al. 6) raises the agreed term up to 180 days: declared by the company, which takes
// responsibility for it.

export type PaymentLawSetting = {
  annualTurnoverHt: string | null; turnoverYear: number | null; sectorDecreeRef: string | null; sectorMaxDays: number | null;
  bracket: Bracket | null; maxConventionDays: number; certifier: "AUDITOR" | "ACCOUNTANT" | null;
};

/** The company's settings for the law, readable in any transaction of the company. */
export async function paymentLawSetting(tx: Tx, tenantId: string): Promise<PaymentLawSetting> {
  const s = await tx.tenantSettings.findUnique({
    where: { tenantId }, select: { annualTurnoverHt: true, turnoverYear: true, sectorDecreeRef: true, sectorMaxDays: true },
  });
  const turnover = s?.annualTurnoverHt ? s.annualTurnoverHt.toFixed(2) : null;
  return {
    annualTurnoverHt: turnover, turnoverYear: s?.turnoverYear ?? null, sectorDecreeRef: s?.sectorDecreeRef ?? null, sectorMaxDays: s?.sectorMaxDays ?? null,
    bracket: bracketOf(turnover), maxConventionDays: maxConventionDays(s?.sectorMaxDays), certifier: turnover ? certifierOf(turnover) : null,
  };
}

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;

export const getPaymentLawSettingSpec: ActionSpec<Record<string, never>, PaymentLawSetting> = {
  permission: "settings.company.view", input: empty,
  handler: async ({ ctx, tx }) => paymentLawSetting(tx, ctx.tenantId),
};

const blank = (v: unknown) => (v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? undefined : v);
const intFrom = (v: unknown) => (typeof v === "string" ? Number(normalizeDigits(v.trim())) : v);
const input = z.object({
  annualTurnoverHt: z.preprocess(blank, madAmountSchema(14).optional()),
  turnoverYear: z.preprocess((v) => { const b = blank(v); return b === undefined ? undefined : intFrom(b); },
    z.number({ message: "errors.validation" }).int({ message: "errors.validation" }).min(2000, { message: "errors.turnover_year" }).optional()),
  sectorDecreeRef: z.preprocess(blank, z.string().trim().min(3, { message: "errors.sector_decree_ref" }).max(300).optional()),
  sectorMaxDays: z.preprocess((v) => { const b = blank(v); return b === undefined ? undefined : intFrom(b); },
    z.number({ message: "errors.sector_days" }).int({ message: "errors.sector_days" })
      .min(LEGAL_MAX_CONVENTION_DAYS + 1, { message: "errors.sector_days" }).max(SECTOR_DECREE_MAX_DAYS, { message: "errors.sector_days" }).optional()),
  acceptSectorResponsibility: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()),
}).superRefine((i, c) => {
  if (i.annualTurnoverHt !== undefined && i.turnoverYear === undefined) c.addIssue({ code: "custom", path: ["turnoverYear"], message: "errors.turnover_year" });
  if ((i.sectorDecreeRef === undefined) !== (i.sectorMaxDays === undefined)) {
    c.addIssue({ code: "custom", path: [i.sectorDecreeRef === undefined ? "sectorDecreeRef" : "sectorMaxDays"], message: i.sectorDecreeRef === undefined ? "errors.sector_decree_ref" : "errors.sector_days" });
  }
});
type Input = z.output<typeof input>;

export const updatePaymentLawSettingSpec: ActionSpec<Input, PaymentLawSetting> = {
  permission: "settings.company.update", input: input as unknown as z.ZodType<Input>,
  handler: async ({ ctx, input, tx }) => {
    if (input.turnoverYear !== undefined && input.turnoverYear > casablancaToday().getUTCFullYear()) {
      throw new ActionError("VALIDATION", "errors.validation", { turnoverYear: ["errors.turnover_year"] });
    }
    const before = await paymentLawSetting(tx, ctx.tenantId);
    const sectorChanged = (input.sectorDecreeRef ?? null) !== before.sectorDecreeRef || (input.sectorMaxDays ?? null) !== before.sectorMaxDays;
    if (input.sectorDecreeRef !== undefined && sectorChanged && !input.acceptSectorResponsibility) {
      throw new ActionError("VALIDATION", "errors.validation", { acceptSectorResponsibility: ["errors.payment_term_responsibility_required"] });
    }
    const data = {
      annualTurnoverHt: input.annualTurnoverHt ?? null, turnoverYear: input.annualTurnoverHt !== undefined ? input.turnoverYear ?? null : null,
      sectorDecreeRef: input.sectorDecreeRef ?? null, sectorMaxDays: input.sectorMaxDays ?? null,
    };
    await tx.tenantSettings.upsert({ where: { tenantId: ctx.tenantId }, update: data, create: { tenantId: ctx.tenantId, ...data } });
    const after = await paymentLawSetting(tx, ctx.tenantId);
    await recordAudit(tx, ctx, {
      action: "company.payment_law_update", entity: "tenant_settings",
      before: { annualTurnoverHt: before.annualTurnoverHt, turnoverYear: before.turnoverYear, sectorDecreeRef: before.sectorDecreeRef, sectorMaxDays: before.sectorMaxDays },
      after: { annualTurnoverHt: after.annualTurnoverHt, turnoverYear: after.turnoverYear, sectorDecreeRef: after.sectorDecreeRef, sectorMaxDays: after.sectorMaxDays, sectorResponsibility: sectorChanged && !!input.sectorDecreeRef },
    });
    return after;
  },
};

/** Bank Al-Maghrib policy rate in force on a date (tax_rule, kind BAM_POLICY_RATE), or null when none is known. */
export async function bamRateAt(tx: Tx, date: Date): Promise<{ ratePercent: string; verified: boolean } | null> {
  const r = await tx.taxRule.findFirst({
    where: { kind: "BAM_POLICY_RATE", status: { not: "RETIRED" }, effectiveFrom: { lte: date } },
    orderBy: { effectiveFrom: "desc" },
  });
  return r ? { ratePercent: r.ratePercent.toFixed(2), verified: r.status === "VALIDATED" } : null;
}

/** Ceiling of the payment term for the customer and supplier forms (120 days, or the declared sector decree). */
export const customerTermCeilingSpec: ActionSpec<Record<string, never>, { maxDays: number }> = {
  permission: "crm.customers.view", input: empty,
  handler: async ({ ctx, tx }) => ({ maxDays: (await paymentLawSetting(tx, ctx.tenantId)).maxConventionDays }),
};
export const supplierTermCeilingSpec: ActionSpec<Record<string, never>, { maxDays: number }> = {
  permission: "purchases.suppliers.view", input: empty,
  handler: async ({ ctx, tx }) => ({ maxDays: (await paymentLawSetting(tx, ctx.tenantId)).maxConventionDays }),
};
