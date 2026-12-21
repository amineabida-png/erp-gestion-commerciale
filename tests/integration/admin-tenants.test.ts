import { decodeFieldMessage } from "@/platform/actions/field-message";
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { changeTenantPlan, extendTrial, getTenantDetail, listTenants, setTenantSuspended } from "@/platform/admin/tenants";
import { runAction } from "@/platform/actions/define-action";
import { createBranchSpec } from "@/modules/settings/branches/specs";
import { resolveContext } from "@/platform/auth/context";
import { platformDb } from "@/platform/admin/db";
import { adminContext } from "../helpers/context";
import { createUserFixture } from "../helpers/fixtures";

let adminId: string;
let small: string, big: string;
const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);

beforeAll(async () => {
  adminId = (await createUserFixture()).id;
  await platformDb.platformAdmin.create({ data: { userId: adminId } });
  const s = `S_${randomUUID().slice(0, 6).toUpperCase()}`;
  const b = `B_${randomUUID().slice(0, 6).toUpperCase()}`;
  await platformDb.plan.create({ data: { code: s, name: { fr: "Petit" }, limits: { maxUsers: 1, maxBranches: 1, maxWarehouses: null }, modules: ["crm"], priceMonthlyMad: "99" } });
  await platformDb.plan.create({ data: { code: b, name: { fr: "Grand" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: ["crm", "catalog"], priceMonthlyMad: "499" } });
  small = s; big = b;
});

const reload = (userId: string, tenantId: string) => resolveContext({ userId, activeTenantId: tenantId, ip: null, userAgent: null, locale: "fr" });

describe("gestion des entreprises", () => {
  it("refuse un non-Super Admin", async () => {
    const { tenantId } = await adminContext();
    expect(code(await changeTenantPlan((await createUserFixture()).id, { tenantId, planCode: big }))).toBe("FORBIDDEN");
  });

  it("passer à un abonnement trop petit est refusé avec la liste des dépassements, rien ne change", async () => {
    const { tenantId } = await adminContext();
    const u = await createUserFixture();
    const role = await platformDb.role.findFirstOrThrow({ where: { tenantId, key: "accountant" } });
    await platformDb.membership.create({ data: { tenantId, userId: u.id, roleId: role.id } });
    const before = await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const r = await changeTenantPlan(adminId, { tenantId, planCode: small });
    expect(code(r)).toBe("LIMIT_REACHED");
    expect(!r.ok && r.error.messageKey).toBe("errors.plan_limits_exceeded");
    expect(!r.ok && decodeFieldMessage(r.error.fieldErrors?.planCode?.[0] ?? "")).toEqual({ key: "tenants.overrun_maxUsers", params: { used: 2, max: 1 } });
    expect((await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } })).planId).toBe(before.planId);
  });

  it("changer d'abonnement désactive les modules hors du nouveau plan et le client le voit dans son journal", async () => {
    const { tenantId } = await adminContext();
    await platformDb.tenantModule.upsert({ where: { tenantId_moduleKey: { tenantId, moduleKey: "catalog" } }, update: { enabled: true }, create: { tenantId, moduleKey: "catalog", enabled: true } });
    expect(code(await changeTenantPlan(adminId, { tenantId, planCode: small }))).toBe("OK");
    expect((await platformDb.tenantModule.findUniqueOrThrow({ where: { tenantId_moduleKey: { tenantId, moduleKey: "catalog" } } })).enabled).toBe(false);
    expect(await platformDb.auditLog.findFirst({ where: { tenantId, action: "platform.plan_change" } })).not.toBeNull();
  });

  it("suspension : motif obligatoire, puis toute écriture est refusée ; la réactivation rétablit le statut", async () => {
    const { tenantId, userId } = await adminContext();
    expect(code(await setTenantSuspended(adminId, { tenantId, suspended: true, reason: "" }))).toBe("VALIDATION");
    expect(code(await setTenantSuspended(adminId, { tenantId, suspended: true, reason: "Fraude au paiement signalée" }))).toBe("OK");
    const ctx = await reload(userId, tenantId);
    expect(ctx.tenantStatus).toBe("SUSPENDED");
    const w = await runAction(createBranchSpec, ctx, { code: "SUS", name: "Suspendue" });
    expect(w.ok ? "OK" : w.error.code).toBe("READ_ONLY");
    expect(code(await setTenantSuspended(adminId, { tenantId, suspended: false, reason: "Paiement régularisé" }))).toBe("OK");
    expect((await reload(userId, tenantId)).tenantStatus).toBe("TRIAL");
  });

  it("prolonger l'essai : 1 à 90 jours, seulement pendant l'essai", async () => {
    const { tenantId } = await adminContext();
    const before = (await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } })).trialEndsAt!;
    expect(code(await extendTrial(adminId, { tenantId, days: 91 }))).toBe("VALIDATION");
    expect(code(await extendTrial(adminId, { tenantId, days: 10 }))).toBe("OK");
    const after = (await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } })).trialEndsAt!;
    expect(after.getTime() - before.getTime()).toBe(10 * 86_400_000);
    await platformDb.tenant.update({ where: { id: tenantId }, data: { status: "ACTIVE" } });
    expect(code(await extendTrial(adminId, { tenantId, days: 5 }))).toBe("CONFLICT");
  });

  it("prolonger l'essai est refusé tant qu'une facture impayée est ouverte (elle rendrait l'entreprise en lecture seule pendant l'essai)", async () => {
    const { tenantId } = await adminContext();
    const now = new Date();
    const inv = await platformDb.subscriptionInvoice.create({
      data: {
        tenantId, number: `TST-${randomUUID().slice(0, 12)}`, kind: "INVOICE", planCode: "X", planName: { fr: "X" }, periodStart: now, periodEnd: now,
        issuedAt: now, dueAt: now, amountHt: "100", vatRate: "20", vatAmount: "20", amountTtc: "120", vatRuleStatus: "UNVERIFIED", issuer: {}, customer: {},
      },
    });
    const r = await extendTrial(adminId, { tenantId, days: 10 });
    expect(!r.ok && [r.error.code, r.error.messageKey]).toEqual(["CONFLICT", "errors.open_invoice_blocks_trial"]);
    await platformDb.subscriptionInvoice.update({ where: { id: inv.id }, data: { status: "CANCELLED" } });
    expect(code(await extendTrial(adminId, { tenantId, days: 10 }))).toBe("OK");
  });

  it("recherche par ICE ou par email de l'administrateur, et fiche détaillée avec l'usage", async () => {
    const { tenantId, userId } = await adminContext();
    const ice = (await platformDb.companyProfile.findFirstOrThrow({ where: { tenantId } })).ice;
    const email = (await platformDb.user.findUniqueOrThrow({ where: { id: userId } })).email;
    expect((await listTenants({ q: email, page: 1 })).rows.map((r) => r.id)).toEqual([tenantId]);
    expect((await listTenants({ q: ice ?? "", page: 1 })).rows.map((r) => r.id)).toContain(tenantId);
    const d = await getTenantDetail(tenantId);
    expect(d?.usage.maxUsers).toEqual({ used: 1, max: 3 });
    expect(d?.effective.status).toBe("TRIAL");
  });
});
