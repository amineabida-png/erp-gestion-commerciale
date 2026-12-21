import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";
import type { RequestContext } from "@/platform/auth/context";

/** Loads a role of the active tenant (RLS) with its permissions, or throws NOT_FOUND. */
export async function loadOwnRole(tx: Tx, roleId: string) {
  const role = await tx.role.findUnique({ where: { id: roleId }, include: { permissions: true } });
  if (!role) throw new ActionError("NOT_FOUND", "errors.notFound");
  return role;
}

/** Nobody may grant permissions they do not hold themselves (no privilege escalation). */
export function assertCanGrant(ctx: RequestContext, permissions: Iterable<string>) {
  for (const p of permissions) if (!ctx.permissions.has(p)) throw new ActionError("FORBIDDEN", "errors.cannotGrant");
}

/** Number of ACTIVE admins of the tenant other than `excludingMembershipId`. */
export async function otherActiveAdmins(tx: Tx, tenantId: string, excludingMembershipId: string) {
  return tx.membership.count({
    where: { tenantId, status: "ACTIVE", role: { key: "admin" }, id: { not: excludingMembershipId } },
  });
}

/** Checks that every branch id belongs to the active tenant (FKs are not checked by RLS). */
export async function assertOwnBranches(tx: Tx, branchIds: string[]) {
  if (!branchIds.length) return;
  const found = await tx.branch.count({ where: { id: { in: branchIds } } });
  if (found !== new Set(branchIds).size) throw new ActionError("NOT_FOUND", "errors.notFound");
}
