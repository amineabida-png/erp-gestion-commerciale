import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { recordAudit } from "@/platform/audit/audit";
import { CASH_STAMP_EXEMPTIONS, type CashStampExemption } from "@/modules/sales/payments/stamp";

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;

export const getCashStampSettingSpec: ActionSpec<Record<string, never>, { exemption: CashStampExemption | null }> = {
  permission: "settings.company.view", input: empty,
  handler: async ({ ctx, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { cashStampExemption: true } });
    return { exemption: (s?.cashStampExemption as CashStampExemption | null) ?? null };
  },
};

const input = z.object({ exemption: z.preprocess((v) => (v === "" ? null : v), z.enum(CASH_STAMP_EXEMPTIONS).nullable()) });
/** Exception to the cash stamp (CGI art. 252-I-B, 2nd paragraph), declared by the company. */
export const updateCashStampSettingSpec: ActionSpec<z.infer<typeof input>, { exemption: CashStampExemption | null }> = {
  permission: "settings.company.update", input,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { cashStampExemption: true } });
    await tx.tenantSettings.upsert({ where: { tenantId: ctx.tenantId }, update: { cashStampExemption: input.exemption }, create: { tenantId: ctx.tenantId, cashStampExemption: input.exemption } });
    await recordAudit(tx, ctx, { action: "company.cash_stamp_update", entity: "tenant_settings", before, after: { cashStampExemption: input.exemption } });
    return { exemption: input.exemption };
  },
};
