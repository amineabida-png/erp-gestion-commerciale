import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { currentUsage, getPlanForTenant, type LimitKey } from "@/platform/tenancy/limits";
import { listOwnVouchers } from "@/platform/admin/vouchers-tenant";

const LIMIT_KEYS: LimitKey[] = ["maxUsers", "maxBranches", "maxWarehouses"];

type OwnVoucher = Awaited<ReturnType<typeof listOwnVouchers>>[number];

/** Everything the "Abonnement" page shows, read through RLS (the company's own vouchers only). */
export const getSubscriptionSpec: ActionSpec<Record<string, never>, {
  plan: { code: string; name: unknown; priceMad: string; period: string };
  usage: Record<LimitKey, { used: number; max: number | null }>;
  status: string; trialEndsAt: Date | null; paidUntil: Date | null;
  vouchers: OwnVoucher[];
  contact: { paymentInstructions: string | null; email: string | null; phone: string | null } | null;
}> = {
  permission: "settings.subscription.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) => {
    const plan = await getPlanForTenant(tx, ctx.tenantId);
    const usage = {} as Record<LimitKey, { used: number; max: number | null }>;
    for (const k of LIMIT_KEYS) usage[k] = { used: await currentUsage(tx, ctx.tenantId, k), max: plan.limits[k] ?? null };
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { status: true, trialEndsAt: true, paidUntil: true } });
    const contact = await tx.platformSetting.findUnique({ where: { id: 1 }, select: { paymentInstructions: true, email: true, phone: true } });
    return {
      plan: { code: plan.code, name: plan.name, priceMad: plan.priceMad.toFixed(2), period: plan.period },
      usage, status: tenant.status, trialEndsAt: tenant.trialEndsAt, paidUntil: tenant.paidUntil,
      vouchers: await listOwnVouchers(tx),
      contact,
    };
  },
};
