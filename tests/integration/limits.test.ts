import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { runAction } from "@/platform/actions/define-action";
import { withTenant } from "@/platform/db/tenant";
import { assertWithinLimit } from "@/platform/tenancy/limits";
import { setTenantModuleSpec } from "@/modules/settings/modules/specs";
import { platformDb } from "@/platform/admin/db";
import { adminContext } from "../helpers/context";

let admin: Awaited<ReturnType<typeof adminContext>>;

beforeAll(async () => {
  admin = await adminContext();
});

describe("modules activables", () => {
  it("activer un module absent du plan Starter (accounting) est refusé", async () => {
    const res = await runAction(setTenantModuleSpec, admin.ctx, { key: "accounting", enabled: true });
    expect(res).toEqual({ ok: false, error: { code: "LIMIT_REACHED", messageKey: "errors.moduleNotInPlan" } });
  });

  it("désactiver catalog alors que sales est actif → CONFLICT", async () => {
    const res = await runAction(setTenantModuleSpec, admin.ctx, { key: "catalog", enabled: false });
    expect(res).toEqual({ ok: false, error: { code: "CONFLICT", messageKey: "errors.moduleRequiredBy" } });
  });

  it("activer sales sans crm actif → CONFLICT", async () => {
    await runAction(setTenantModuleSpec, admin.ctx, { key: "sales", enabled: false });
    await runAction(setTenantModuleSpec, admin.ctx, { key: "crm", enabled: false });
    const res = await runAction(setTenantModuleSpec, admin.ctx, { key: "sales", enabled: true });
    expect(res).toEqual({ ok: false, error: { code: "CONFLICT", messageKey: "errors.moduleRequires" } });
  });

  it("une action liée au module sales échoue quand sales est désactivé", async () => {
    const res = await runAction(
      { permission: "settings.company.view", module: "sales", input: z.object({}), handler: async () => "ok" },
      admin.ctx, {},
    );
    expect(res).toEqual({ ok: false, error: { code: "MODULE_DISABLED", messageKey: "errors.moduleDisabled" } });
  });

  it("le changement est audité", async () => {
    const res = await runAction(setTenantModuleSpec, admin.ctx, { key: "crm", enabled: true });
    expect(res.ok).toBe(true);
    expect(await platformDb.auditLog.count({ where: { tenantId: admin.tenantId, action: "module.update" } })).toBeGreaterThan(0);
  });

  it("une clé de module inconnue → VALIDATION", async () => {
    const res = await runAction(setTenantModuleSpec, admin.ctx, { key: "hacking", enabled: true });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("VALIDATION");
  });
});

describe("limites du plan", () => {
  it("Starter (maxBranches: 1) : à la limite → LIMIT_REACHED", async () => {
    const t = await adminContext();
    await platformDb.branch.create({ data: { tenantId: t.tenantId, code: "B1", name: "Agence 1" } });
    await expect(withTenant(t.ctx, (tx) => assertWithinLimit(tx, t.tenantId, "maxBranches"))).rejects.toMatchObject({ code: "LIMIT_REACHED" });
  });

  it("sous la limite → OK ; limite null → illimité", async () => {
    const t = await adminContext();
    await expect(withTenant(t.ctx, (tx) => assertWithinLimit(tx, t.tenantId, "maxBranches"))).resolves.toBeUndefined();
    const unlimited = await platformDb.plan.create({
      data: { code: `UNL-${t.tenantId.slice(0, 6)}`, name: { fr: "U" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: [], priceMonthlyMad: "0" },
    });
    await platformDb.tenant.update({ where: { id: t.tenantId }, data: { planId: unlimited.id } });
    for (let i = 0; i < 3; i++) await platformDb.branch.create({ data: { tenantId: t.tenantId, code: `U${i}`, name: `U${i}` } });
    await expect(withTenant(t.ctx, (tx) => assertWithinLimit(tx, t.tenantId, "maxBranches"))).resolves.toBeUndefined();
  });

  it("maxUsers compte les membres actifs et invités", async () => {
    const t = await adminContext(); // 1 admin, Starter = 3
    const role = await platformDb.role.findFirstOrThrow({ where: { tenantId: t.tenantId, key: "basic_user" } });
    for (let i = 0; i < 2; i++) {
      const u = await platformDb.user.create({ data: { name: `u${i}`, email: `lim-${i}-${t.tenantId.slice(0, 8)}@test.ma` } });
      await platformDb.membership.create({ data: { tenantId: t.tenantId, userId: u.id, roleId: role.id, status: i === 0 ? "INVITED" : "ACTIVE" } });
    }
    await expect(withTenant(t.ctx, (tx) => assertWithinLimit(tx, t.tenantId, "maxUsers"))).rejects.toMatchObject({ code: "LIMIT_REACHED" });
  });
});

describe("limites sous concurrence", () => {
  it("deux invitations simultanées ne dépassent pas la limite d'utilisateurs", async () => {
    const { adminContext } = await import("../helpers/context");
    const { runAction } = await import("@/platform/actions/define-action");
    const { inviteMemberSpec } = await import("@/modules/users/members/specs");
    const { platformDb } = await import("@/platform/admin/db");
    const { tenantId, ctx } = await adminContext(); // STARTER de test : 3 utilisateurs, 1 déjà présent
    const role = await platformDb.role.findFirstOrThrow({ where: { tenantId, key: "accountant" } });
    const invite = (i: number) => runAction(inviteMemberSpec, ctx, { email: `race-${i}-${tenantId.slice(0, 6)}@test.ma`, roleId: role.id, branchScope: "ALL", branchIds: [] });
    const results = await Promise.all([1, 2, 3, 4].map(invite));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(await platformDb.membership.count({ where: { tenantId, status: { in: ["ACTIVE", "INVITED"] } } })).toBe(3);
  });
});
