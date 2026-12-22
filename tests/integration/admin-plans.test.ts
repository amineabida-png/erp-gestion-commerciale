import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createPlan, listPlans, updatePlan } from "@/platform/admin/plans";
import { platformDb } from "@/platform/admin/db";
import { adminContext } from "../helpers/context";
import { createUserFixture } from "../helpers/fixtures";

let adminId: string;
const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);
const planCode = () => `T_${randomUUID().slice(0, 6).toUpperCase()}`;
const base = (c: string) => ({
  code: c, name: { fr: "Test", ar: "اختبار", en: "Test" }, priceMad: "299.00",
  limits: { maxUsers: "5", maxBranches: "", maxWarehouses: "2" }, modules: ["crm", "catalog", "sales", "cash"], active: true,
});

beforeAll(async () => {
  adminId = (await createUserFixture()).id;
  await platformDb.platformAdmin.create({ data: { userId: adminId } });
});

describe("gestion des abonnements", () => {
  it("refuse un non-Super Admin", async () => {
    expect(code(await createPlan((await createUserFixture()).id, base(planCode())))).toBe("FORBIDDEN");
  });

  it("crée un plan ; limite vide = illimitée ; code en double refusé", async () => {
    const c = planCode();
    expect(code(await createPlan(adminId, base(c)))).toBe("OK");
    const p = await platformDb.plan.findUniqueOrThrow({ where: { code: c } });
    expect(p.limits).toEqual({ maxUsers: 5, maxBranches: null, maxWarehouses: 2 });
    expect(p.priceMad.toFixed(2)).toBe("299.00");
    expect(code(await createPlan(adminId, base(c)))).toBe("CONFLICT");
  });

  it("périodicité et nombre de places : mois par défaut, à vie avec un plafond", async () => {
    const m = planCode();
    expect(code(await createPlan(adminId, base(m)))).toBe("OK");
    expect(await platformDb.plan.findUniqueOrThrow({ where: { code: m } })).toMatchObject({ period: "MONTH", maxSubscriptions: null });
    const l = planCode();
    expect(code(await createPlan(adminId, { ...base(l), period: "LIFETIME", maxSubscriptions: "15" }))).toBe("OK");
    expect(await platformDb.plan.findUniqueOrThrow({ where: { code: l } })).toMatchObject({ period: "LIFETIME", maxSubscriptions: 15 });
    expect(code(await updatePlan(adminId, { ...base(l), period: "YEAR", maxSubscriptions: "" }))).toBe("OK");
    expect(await platformDb.plan.findUniqueOrThrow({ where: { code: l } })).toMatchObject({ period: "YEAR", maxSubscriptions: null });
    expect(code(await createPlan(adminId, { ...base(planCode()), period: "WEEK" }))).toBe("VALIDATION");
  });

  it("refuse un prix négatif, une limite à 0 et un module sans ses prérequis", async () => {
    const r = await createPlan(adminId, { ...base(planCode()), priceMad: "-1", limits: { maxUsers: "0", maxBranches: "", maxWarehouses: "" }, modules: ["pos"] });
    expect(!r.ok && Object.keys(r.error.fieldErrors ?? {}).sort()).toEqual(["limits", "modules", "priceMad"]);
  });

  it("retirer un module d'un plan le désactive chez les entreprises de ce plan, avec une trace par entreprise", async () => {
    const c = planCode();
    await createPlan(adminId, base(c));
    const plan = await platformDb.plan.findUniqueOrThrow({ where: { code: c } });
    const { tenantId } = await adminContext();
    await platformDb.tenant.update({ where: { id: tenantId }, data: { planId: plan.id } });
    await platformDb.tenantModule.upsert({
      where: { tenantId_moduleKey: { tenantId, moduleKey: "cash" } }, update: { enabled: true }, create: { tenantId, moduleKey: "cash", enabled: true },
    });
    expect(code(await updatePlan(adminId, { ...base(c), modules: ["crm", "catalog", "sales"] }))).toBe("OK");
    const m = await platformDb.tenantModule.findUniqueOrThrow({ where: { tenantId_moduleKey: { tenantId, moduleKey: "cash" } } });
    expect(m.enabled).toBe(false);
    const audit = await platformDb.auditLog.findFirst({ where: { tenantId, action: "platform.module_removed" } });
    expect(audit?.after).toMatchObject({ module: "cash", plan: c });
  });

  it("liste les plans avec le nombre d'entreprises", async () => {
    const plans = await listPlans();
    expect(plans.find((p) => p.code === "MENSUELLE")?.tenantCount).toBeGreaterThanOrEqual(0);
  });
});
