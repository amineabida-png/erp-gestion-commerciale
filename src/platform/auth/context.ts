import { loadTenantStatus, type StatusReason } from "@/platform/tenancy/status";
import { withTenant, withUser } from "@/platform/db/tenant";
import { appDb } from "@/platform/db/client";
import type { TenantStatus } from "@/generated/prisma/enums";
import { PERMISSIONS } from "@/platform/permissions/catalog";

/** A support session is read-only: every `.view` permission, nothing else. */
export const SUPPORT_PERMISSIONS: ReadonlySet<string> = new Set(PERMISSIONS.filter((p) => p.endsWith(".view")));

export type Locale = "fr" | "ar" | "en";

export type RequestContext = {
  userId: string;
  tenantId: string;
  membershipId: string;
  roleKey: string;
  permissions: ReadonlySet<string>;
  branchScope: "ALL" | string[];
  tenantStatus: TenantStatus;
  /** Why the tenant is read-only or suspended (null when the stored status applies as is). */
  statusReason: StatusReason;
  locale: Locale;
  isSupportSession: boolean;
  ip: string | null;
  userAgent: string | null;
};

export class UnauthenticatedError extends Error {
  constructor() {
    super("UNAUTHENTICATED");
  }
}
export class NoActiveTenantError extends Error {
  constructor() {
    super("NO_ACTIVE_TENANT");
  }
}

export type ResolveInput = {
  userId: string;
  activeTenantId: string | null;
  /** Current session id (lets an invalid support session be closed and traced). */
  sessionId?: string | null;
  /** From the session; set only by startSupportSession. */
  supportGrantId?: string | null;
  ip: string | null;
  userAgent: string | null;
  locale: Locale;
};

/** Builds the request context from an authenticated user and the session's active tenant. */
export async function resolveContext(input: ResolveInput): Promise<RequestContext> {
  if (!input.activeTenantId) throw new NoActiveTenantError();
  const tenantId = input.activeTenantId;
  if (input.supportGrantId) return resolveSupportContext(input, tenantId, input.supportGrantId);

  const found = await withTenant({ tenantId, userId: input.userId }, async (tx) => {
    const membership = await tx.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId: input.userId } },
      include: { role: { include: { permissions: true } }, branches: true },
    });
    const tenant = await loadTenantStatus(tx, tenantId);
    return { membership, tenant };
  });

  const { membership, tenant } = found;
  if (!membership || membership.status !== "ACTIVE" || !tenant) throw new NoActiveTenantError();

  return {
    userId: input.userId,
    tenantId,
    membershipId: membership.id,
    roleKey: membership.role.key,
    permissions: new Set(membership.role.permissions.map((p) => p.permission)),
    branchScope: membership.branchScope === "ALL" ? "ALL" : membership.branches.map((b) => b.branchId),
    tenantStatus: tenant.status,
    statusReason: tenant.reason,
    locale: input.locale,
    isSupportSession: false,
    ip: input.ip,
    userAgent: input.userAgent,
  };
}

/**
 * Support session: the user must still be a platform admin and the grant must belong to this tenant,
 * be unrevoked and unexpired — checked on EVERY request, so revocation/expiry take effect immediately.
 * Reads go through withTenant (RLS applies; there is no bypass).
 */
async function resolveSupportContext(input: ResolveInput, tenantId: string, grantId: string): Promise<RequestContext> {
  const found = await withTenant({ tenantId, userId: input.userId }, async (tx) => {
    const grant = await tx.supportGrant.findFirst({ where: { id: grantId, tenantId }, select: { id: true, revokedAt: true, expiresAt: true } });
    const admin = await tx.platformAdmin.findUnique({ where: { userId: input.userId }, select: { id: true } });
    const tenant = await loadTenantStatus(tx, tenantId);
    return { grant, admin, tenant };
  });
  const reason = !found.grant || found.grant.revokedAt ? "revoked" : found.grant.expiresAt <= new Date() ? "expired" : !found.admin ? "revoked" : null;
  if (reason || !found.tenant) {
    if (input.sessionId) {
      const { closeInvalidSupportSession } = await import("@/platform/support/audit");
      await closeInvalidSupportSession({
        sessionId: input.sessionId, userId: input.userId, tenantId, grantId, reason: reason ?? "revoked", ip: input.ip, userAgent: input.userAgent,
      });
    }
    throw new NoActiveTenantError();
  }
  return {
    userId: input.userId,
    tenantId,
    membershipId: "",
    roleKey: "support",
    permissions: SUPPORT_PERMISSIONS,
    branchScope: "ALL",
    tenantStatus: found.tenant.status,
    statusReason: found.tenant.reason,
    locale: input.locale,
    isSupportSession: true,
    ip: input.ip,
    userAgent: input.userAgent,
  };
}

/** Tenants the user can switch to (ACTIVE memberships only). */
export async function listUserTenants(userId: string) {
  return withUser(userId, async (tx) => {
    const memberships = await tx.membership.findMany({
      where: { userId, status: "ACTIVE" },
      include: { role: { select: { key: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });
    const tenants = await tx.tenant.findMany({
      where: { id: { in: memberships.map((m) => m.tenantId) } },
      select: { id: true, name: true, status: true },
    });
    return memberships.map((m) => ({
      tenantId: m.tenantId,
      tenantName: tenants.find((t) => t.id === m.tenantId)?.name ?? "",
      role: m.role,
    }));
  });
}

/** Changes the session's active tenant after checking an ACTIVE membership exists. */
export async function switchActiveTenant(args: { userId: string; sessionId: string; tenantId: string }) {
  const tenants = await listUserTenants(args.userId);
  if (!tenants.some((t) => t.tenantId === args.tenantId)) throw new NoActiveTenantError();
  const current = await appDb.session.findFirst({ where: { id: args.sessionId, userId: args.userId }, select: { activeTenantId: true, supportGrantId: true } });
  if (current?.supportGrantId) {
    const { recordSupportSessionEnd } = await import("@/platform/support/audit");
    await recordSupportSessionEnd({ userId: args.userId, ...current, reason: "switched" });
  }
  const res = await appDb.session.updateMany({
    where: { id: args.sessionId, userId: args.userId },
    data: { activeTenantId: args.tenantId, supportGrantId: null },
  });
  if (res.count !== 1) throw new UnauthenticatedError();
}
