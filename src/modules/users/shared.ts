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

/**
 * Acting on an existing member requires holding every permission of their CURRENT role
 * (a manager cannot demote or disable someone above them), and only an admin may change their own membership.
 */
export function assertCanManage(ctx: RequestContext, target: { userId: string; permissions: Iterable<string> }) {
  if (target.userId === ctx.userId && ctx.roleKey !== "admin") throw new ActionError("FORBIDDEN", "errors.cannotGrant");
  assertCanGrant(ctx, target.permissions);
}

/** A member limited to some branches can only give access to those branches. */
export function assertWithinOwnScope(ctx: RequestContext, scope: "ALL" | "LIST", branchIds: string[]) {
  if (ctx.branchScope === "ALL") return;
  const own = new Set(ctx.branchScope);
  if (scope === "ALL" || branchIds.some((b) => !own.has(b))) throw new ActionError("FORBIDDEN", "errors.cannotGrant");
}

/** Serialises admin changes of a tenant (prevents two concurrent changes from removing the last admin). */
export async function lockAdminMemberships(tx: Tx, tenantId: string) {
  await tx.$queryRaw`SELECT m.id FROM membership m JOIN role r ON r.id = m.role_id
    WHERE m.tenant_id = ${tenantId}::uuid AND r.key = 'admin' ORDER BY m.id FOR UPDATE OF m`;
}
