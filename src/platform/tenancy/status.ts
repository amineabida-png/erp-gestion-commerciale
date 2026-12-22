import type { Tx } from "@/platform/db/tenant";

export type EffectiveStatus = "TRIAL" | "ACTIVE" | "READ_ONLY" | "SUSPENDED";
export type StatusReason = "trial_expired" | "invoice_overdue" | "suspended" | null;

export const DEFAULT_GRACE_DAYS = 7;

/**
 * Status actually applied to a tenant (spec §10 bis: unpaid or trial over → read-only with export,
 * never deletion). Computed on read, so no scheduled job is needed for the switch.
 */
export function effectiveTenantStatus(
  t: { status: EffectiveStatus; trialEndsAt: Date | null; oldestUnpaidDueAt: Date | null },
  now: Date,
  graceDays: number,
): { status: EffectiveStatus; reason: StatusReason } {
  if (t.status === "SUSPENDED") return { status: "SUSPENDED", reason: "suspended" };
  if (t.status === "READ_ONLY") return { status: "READ_ONLY", reason: null };
  if (t.oldestUnpaidDueAt && t.oldestUnpaidDueAt.getTime() + graceDays * 86_400_000 <= now.getTime()) {
    return { status: "READ_ONLY", reason: "invoice_overdue" };
  }
  if (t.status === "TRIAL" && t.trialEndsAt && t.trialEndsAt.getTime() <= now.getTime()) {
    return { status: "READ_ONLY", reason: "trial_expired" };
  }
  return { status: t.status, reason: null };
}

/** Reads what effectiveTenantStatus needs, inside the caller's tenant transaction (RLS applies). */
export async function loadTenantStatus(tx: Tx, tenantId: string, now = new Date()) {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { status: true, trialEndsAt: true } });
  if (!tenant) return null;
  const unpaid = await tx.subscriptionInvoice.findFirst({
    where: { tenantId, kind: "INVOICE", status: "ISSUED" }, orderBy: { dueAt: "asc" }, select: { dueAt: true },
  });
  const settings = await tx.platformSetting.findUnique({ where: { id: 1 }, select: { graceDays: true } });
  return effectiveTenantStatus(
    { status: tenant.status, trialEndsAt: tenant.trialEndsAt, oldestUnpaidDueAt: unpaid?.dueAt ?? null },
    now,
    settings?.graceDays ?? DEFAULT_GRACE_DAYS,
  );
}
