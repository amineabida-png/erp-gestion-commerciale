import { beforeAll, describe, expect, it } from "vitest";
import { createTenantWithOwner } from "@/platform/tenancy/signup";
import { resolveContext, NoActiveTenantError, switchActiveTenant } from "@/platform/auth/context";
import { platformDb } from "@/platform/admin/db";
import { ensureStarterPlan, signupInput } from "../helpers/fixtures";

const meta = { ip: "127.0.0.1", userAgent: "vitest", locale: "fr" as const };

beforeAll(async () => {
  await ensureStarterPlan();
});

async function addMembership(tenantId: string, userId: string, roleKey: string) {
  const role = await platformDb.role.findFirstOrThrow({ where: { tenantId, key: roleKey } });
  return platformDb.membership.create({ data: { tenantId, userId, roleId: role.id } });
}

describe("contexte de requête", () => {
  it("un membre de deux tenants n'obtient que les permissions du tenant actif", async () => {
    const a = await createTenantWithOwner(signupInput());
    const b = await createTenantWithOwner(signupInput());
    // L'admin de A est aussi expert-comptable externe chez B
    await addMembership(b.tenantId, a.userId, "external_accountant");

    const inA = await resolveContext({ userId: a.userId, activeTenantId: a.tenantId, ...meta });
    expect(inA.roleKey).toBe("admin");
    expect(inA.permissions.has("users.members.create")).toBe(true);

    const inB = await resolveContext({ userId: a.userId, activeTenantId: b.tenantId, ...meta });
    expect(inB.tenantId).toBe(b.tenantId);
    expect(inB.roleKey).toBe("external_accountant");
    expect(inB.permissions.has("users.members.create")).toBe(false);
    expect(inB.permissions.has("audit.logs.view")).toBe(true);
  });

  it("switchActiveTenant vers un tenant sans membership est refusé", async () => {
    const a = await createTenantWithOwner(signupInput());
    const b = await createTenantWithOwner(signupInput());
    const session = await platformDb.session.create({
      data: { userId: a.userId, token: `t-${a.userId}`, expiresAt: new Date(Date.now() + 3_600_000), activeTenantId: a.tenantId },
    });
    await expect(switchActiveTenant({ userId: a.userId, sessionId: session.id, tenantId: b.tenantId })).rejects.toBeInstanceOf(NoActiveTenantError);
    const unchanged = await platformDb.session.findUniqueOrThrow({ where: { id: session.id } });
    expect(unchanged.activeTenantId).toBe(a.tenantId);
  });

  it("membership DISABLED → NoActiveTenantError", async () => {
    const a = await createTenantWithOwner(signupInput());
    await platformDb.membership.updateMany({ where: { tenantId: a.tenantId, userId: a.userId }, data: { status: "DISABLED" } });
    await expect(resolveContext({ userId: a.userId, activeTenantId: a.tenantId, ...meta })).rejects.toBeInstanceOf(NoActiveTenantError);
  });

  it("sans tenant actif → NoActiveTenantError", async () => {
    const a = await createTenantWithOwner(signupInput());
    await expect(resolveContext({ userId: a.userId, activeTenantId: null, ...meta })).rejects.toBeInstanceOf(NoActiveTenantError);
  });
});
