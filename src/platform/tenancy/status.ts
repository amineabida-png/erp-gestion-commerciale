import type { Tx } from "@/platform/db/tenant";

export type EffectiveStatus = "TRIAL" | "ACTIVE" | "READ_ONLY" | "SUSPENDED";
export type StatusReason = "trial_expired" | "suspended" | null;

/**
 * Status actually applied to a tenant: a finished free trial makes the company read-only (data kept, never deleted)
 * until the Super Admin activates it. A paid period that ends changes nothing by itself: the Super Admin is warned
 * ("à renouveler") and activates or deactivates by hand (owner's decision, 22/12/2026).
 */
export function effectiveTenantStatus(t: { status: EffectiveStatus; trialEndsAt: Date | null }, now: Date): { status: EffectiveStatus; reason: StatusReason } {
  if (t.status === "SUSPENDED") return { status: "SUSPENDED", reason: "suspended" };
  if (t.status === "READ_ONLY") return { status: "READ_ONLY", reason: null };
  if (t.status === "TRIAL" && t.trialEndsAt && t.trialEndsAt.getTime() <= now.getTime()) {
    return { status: "READ_ONLY", reason: "trial_expired" };
  }
  return { status: t.status, reason: null };
}

/** Reads what effectiveTenantStatus needs, inside the caller's tenant transaction (RLS applies). */
export async function loadTenantStatus(tx: Tx, tenantId: string, now = new Date()) {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { status: true, trialEndsAt: true } });
  if (!tenant) return null;
  return effectiveTenantStatus({ status: tenant.status, trialEndsAt: tenant.trialEndsAt }, now);
}
