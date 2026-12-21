import { resolveContext } from "@/platform/auth/context";
import { createTenantWithOwner } from "@/platform/tenancy/signup";
import { platformDb } from "@/platform/admin/db";
import { ensureStarterPlan, signupInput } from "./fixtures";

/** A real company created through signup, with a resolved context for its admin. */
export async function adminContext() {
  await ensureStarterPlan();
  const { tenantId, userId } = await createTenantWithOwner(signupInput());
  const ctx = await resolveContext({ userId, activeTenantId: tenantId, ip: "10.0.0.1", userAgent: "vitest", locale: "fr" });
  return { tenantId, userId, ctx };
}

/** Adds a member with the given default role to a tenant and returns their context. */
export async function memberContext(tenantId: string, roleKey: string) {
  const user = await platformDb.user.create({ data: { name: roleKey, email: `${roleKey}-${crypto.randomUUID().slice(0, 8)}@test.ma` } });
  const role = await platformDb.role.findFirstOrThrow({ where: { tenantId, key: roleKey } });
  await platformDb.membership.create({ data: { tenantId, userId: user.id, roleId: role.id } });
  const ctx = await resolveContext({ userId: user.id, activeTenantId: tenantId, ip: "10.0.0.2", userAgent: "vitest", locale: "fr" });
  return { userId: user.id, ctx };
}
