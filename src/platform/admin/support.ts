import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import { DEFAULT_MESSAGE, type ActionResult } from "@/platform/actions/errors";

const forbidden: ActionResult<never> = { ok: false, error: { code: "FORBIDDEN", messageKey: DEFAULT_MESSAGE.FORBIDDEN } };

/**
 * A Super Admin opens a support session on a tenant. Requires an ACTIVE grant from that tenant;
 * the session then carries the grant id and resolveContext re-checks it on every request.
 */
export async function startSupportSession(args: { adminUserId: string; sessionId: string; tenantId: string; ip: string | null; userAgent: string | null }): Promise<ActionResult<{ tenantId: string; expiresAt: Date }>> {
  if (!(await isPlatformAdmin(args.adminUserId))) return forbidden;
  const grant = await platformDb.supportGrant.findFirst({
    where: { tenantId: args.tenantId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { expiresAt: "desc" },
  });
  if (!grant) return forbidden;
  // Switching straight to another tenant ends the current support session: trace it.
  const previous = await platformDb.session.findFirst({ where: { id: args.sessionId, userId: args.adminUserId }, select: { activeTenantId: true, supportGrantId: true } });
  if (previous?.supportGrantId && previous.activeTenantId) {
    await platformDb.auditLog.create({
      data: {
        tenantId: previous.activeTenantId, userId: args.adminUserId, action: "support.session_end", entity: "support_grant",
        entityId: previous.supportGrantId, after: { reason: "replaced" }, support: true, ip: args.ip, userAgent: args.userAgent?.slice(0, 500) ?? null,
      },
    });
  }
  return platformDb.$transaction(async (tx) => {
    const res = await tx.session.updateMany({
      where: { id: args.sessionId, userId: args.adminUserId },
      data: { activeTenantId: args.tenantId, supportGrantId: grant.id },
    });
    if (res.count !== 1) return forbidden;
    await tx.auditLog.create({
      data: {
        tenantId: args.tenantId, userId: args.adminUserId, action: "support.session_start", entity: "support_grant", entityId: grant.id,
        support: true, ip: args.ip, userAgent: args.userAgent?.slice(0, 500) ?? null,
      },
    });
    return { ok: true as const, data: { tenantId: args.tenantId, expiresAt: grant.expiresAt } };
  });
}

/** Ends the support session (back to the admin space). */
export async function endSupportSession(args: { adminUserId: string; sessionId: string }): Promise<void> {
  await platformDb.$transaction(async (tx) => {
    const session = await tx.session.findFirst({ where: { id: args.sessionId, userId: args.adminUserId } });
    if (!session?.supportGrantId) return;
    await tx.session.update({ where: { id: session.id }, data: { activeTenantId: null, supportGrantId: null } });
    if (session.activeTenantId) {
      await tx.auditLog.create({
        data: { tenantId: session.activeTenantId, userId: args.adminUserId, action: "support.session_end", entity: "support_grant", entityId: session.supportGrantId, after: { reason: "ended" }, support: true },
      });
    }
  });
}

/** Tenants that currently authorise support (admin space). */
export async function listActiveSupportGrants() {
  const grants = await platformDb.supportGrant.findMany({
    where: { revokedAt: null, expiresAt: { gt: new Date() } },
    include: { tenant: { select: { id: true, name: true } } },
    orderBy: { expiresAt: "asc" },
  });
  return grants.map((g) => ({ id: g.id, tenantId: g.tenantId, tenantName: g.tenant.name, expiresAt: g.expiresAt }));
}
