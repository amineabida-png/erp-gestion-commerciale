import type { Tx } from "@/platform/db/tenant";
import { ActionError } from "@/platform/actions/errors";

export type LimitKey = "maxUsers" | "maxBranches" | "maxWarehouses";
export type PlanLimits = Record<LimitKey, number | null>;

export async function getPlanForTenant(tx: Tx, tenantId: string) {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
  return { ...tenant.plan, limits: tenant.plan.limits as PlanLimits };
}

export async function currentUsage(tx: Tx, tenantId: string, key: LimitKey): Promise<number> {
  switch (key) {
    case "maxUsers":
      // membership is also readable by user_id: always filter on the tenant explicitly.
      return tx.membership.count({ where: { tenantId, status: { in: ["ACTIVE", "INVITED"] } } });
    case "maxBranches":
      return tx.branch.count({ where: { tenantId, active: true } });
    case "maxWarehouses":
      return tx.warehouse.count({ where: { tenantId, active: true } });
  }
}

/** Throws LIMIT_REACHED when adding one more item would exceed the plan (null = unlimited). */
export async function assertWithinLimit(tx: Tx, tenantId: string, key: LimitKey): Promise<void> {
  // Serialises additions per tenant (and with a plan change, which takes the same lock) until commit:
  // two concurrent invitations cannot both pass the count.
  await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${tenantId}::uuid FOR UPDATE`;
  const plan = await getPlanForTenant(tx, tenantId);
  const max = plan.limits[key];
  if (max === null || max === undefined) return;
  if ((await currentUsage(tx, tenantId, key)) >= max) throw new ActionError("LIMIT_REACHED", "errors.limitReached");
}
