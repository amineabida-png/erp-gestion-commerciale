import { withTenant, withUser } from "@/platform/db/tenant";
import { appDb } from "@/platform/db/client";
import type { TenantStatus } from "@/generated/prisma/enums";

export type Locale = "fr" | "ar" | "en";

export type RequestContext = {
  userId: string;
  tenantId: string;
  membershipId: string;
  roleKey: string;
  permissions: ReadonlySet<string>;
  branchScope: "ALL" | string[];
  tenantStatus: TenantStatus;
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
  ip: string | null;
  userAgent: string | null;
  locale: Locale;
};

/** Builds the request context from an authenticated user and the session's active tenant. */
export async function resolveContext(input: ResolveInput): Promise<RequestContext> {
  if (!input.activeTenantId) throw new NoActiveTenantError();
  const tenantId = input.activeTenantId;

  const found = await withTenant({ tenantId, userId: input.userId }, async (tx) => {
    const membership = await tx.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId: input.userId } },
      include: { role: { include: { permissions: true } }, branches: true },
    });
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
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
    locale: input.locale,
    isSupportSession: false,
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
  const res = await appDb.session.updateMany({
    where: { id: args.sessionId, userId: args.userId },
    data: { activeTenantId: args.tenantId },
  });
  if (res.count !== 1) throw new UnauthenticatedError();
}
