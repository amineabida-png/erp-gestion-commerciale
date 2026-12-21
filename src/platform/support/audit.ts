import { withTenant } from "@/platform/db/tenant";
import { appDb } from "@/platform/db/client";
import { recordAudit } from "@/platform/audit/audit";
import type { RequestContext } from "@/platform/auth/context";

// Support traces written with erp_app inside the assisted tenant (audit_log: INSERT only, RLS on tenant_id).

/** A page displayed during a support session (pages read outside runAction, e.g. the dashboard). */
export async function recordSupportPageView(ctx: RequestContext, path: string): Promise<void> {
  if (!ctx.isSupportSession) return;
  await withTenant(ctx, (tx) => recordAudit(tx, ctx, { action: "support.read", entity: "page", entityId: path.slice(0, 200) }));
}

/** A refused or failed call during a support session (written outside the rolled-back transaction). */
export async function recordSupportDenied(ctx: RequestContext, permission: string, code: string): Promise<void> {
  if (!ctx.isSupportSession) return;
  await withTenant(ctx, (tx) => recordAudit(tx, ctx, { action: "support.denied", entity: permission, after: { code } }));
}

export type SupportSessionEndReason = "logout" | "revoked" | "expired" | "switched" | "replaced";

/** Traces the end of a support session that did not end with the "End session" button. */
export async function recordSupportSessionEnd(s: {
  userId: string; activeTenantId: string | null; supportGrantId: string | null; reason: SupportSessionEndReason; ip?: string | null; userAgent?: string | null;
}): Promise<void> {
  if (!s.activeTenantId || !s.supportGrantId) return;
  const tenantId = s.activeTenantId;
  await withTenant({ tenantId, userId: s.userId }, (tx) =>
    tx.auditLog.create({
      data: {
        tenantId, userId: s.userId, action: "support.session_end", entity: "support_grant", entityId: s.supportGrantId,
        after: { reason: s.reason }, support: true, ip: s.ip ?? null, userAgent: s.userAgent?.slice(0, 500) ?? null,
      },
    }),
  );
}

/** Closes a support session whose grant is no longer valid, and traces why. */
export async function closeInvalidSupportSession(args: {
  sessionId: string; userId: string; tenantId: string; grantId: string; reason: SupportSessionEndReason; ip: string | null; userAgent: string | null;
}): Promise<void> {
  const res = await appDb.session.updateMany({
    where: { id: args.sessionId, userId: args.userId, supportGrantId: args.grantId },
    data: { activeTenantId: null, supportGrantId: null },
  });
  if (res.count === 1) {
    await recordSupportSessionEnd({ userId: args.userId, activeTenantId: args.tenantId, supportGrantId: args.grantId, reason: args.reason, ip: args.ip, userAgent: args.userAgent });
  }
}
