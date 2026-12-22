import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { platformDb } from "@/platform/admin/db";
import { createTenantByAdmin, setTenantActive, listTenants } from "@/platform/admin/tenants";
import { acceptInvitation, getInvitation } from "@/modules/users/members/invitations";
import { resolveContext } from "@/platform/auth/context";
import { createUserFixture, ensureStarterPlan } from "../helpers/fixtures";
import { adminContext } from "../helpers/context";

type R = { ok: boolean } & Record<string, unknown>;
const code = (r: R) => (r.ok ? "OK" : (r.error as { code: string }).code);
const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};
let adminId: string, yearly: string;

const input = (over: Record<string, unknown> = {}) => {
  const s = randomUUID().slice(0, 8);
  return { legalName: `Société Créée ${s}`, ice: "001525362000088", city: "Fès", ownerName: "Karim Client", email: `client-${s}@test.ma`, planCode: yearly, start: "TRIAL", withVoucher: "true", ...over };
};

beforeAll(async () => {
  await ensureStarterPlan();
  adminId = (await createUserFixture()).id;
  await platformDb.platformAdmin.create({ data: { userId: adminId } });
  yearly = `Y_${randomUUID().slice(0, 6).toUpperCase()}`;
  await platformDb.plan.create({ data: { code: yearly, name: { fr: "Annuelle" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: ["crm", "catalog", "sales"], priceMad: "990", period: "YEAR" } });
});

describe("comptes créés par le Super Admin", () => {
  it("crée l'entreprise sur la formule choisie, en essai de 10 jours, avec un bon pour et un lien d'invitation", async () => {
    const i = input();
    const r = dataOf(await createTenantByAdmin(adminId, i));
    const t = await platformDb.tenant.findUniqueOrThrow({ where: { id: r.tenantId }, include: { plan: true, paymentVouchers: true } });
    expect(t).toMatchObject({ name: i.legalName, status: "TRIAL" });
    expect(t.plan.code).toBe(yearly);
    expect(t.trialEndsAt!.getTime() - Date.now()).toBeGreaterThan(9 * 86_400_000);
    expect(t.paymentVouchers).toHaveLength(1);
    expect(t.paymentVouchers[0].amountMad.toFixed(2)).toBe("990.00");
    expect(r.inviteUrl).toMatch(/\/invitation\//);
    // Le client choisit son mot de passe avec le lien, puis il est administrateur de son entreprise.
    const token = decodeURIComponent(r.inviteUrl.split("/invitation/")[1]);
    expect(await getInvitation(token)).toMatchObject({ email: i.email, needsPassword: true });
    await acceptInvitation(token, { name: "Karim Client", password: "MotDePasse-Client-2026" });
    const user = await platformDb.user.findUniqueOrThrow({ where: { email: i.email } });
    const ctx = await resolveContext({ userId: user.id, activeTenantId: r.tenantId, ip: null, userAgent: null, locale: "fr" });
    expect(ctx?.permissions.has("settings.company.update")).toBe(true);
  });

  it("peut créer un compte directement actif, sans bon ; refuse un non-Super Admin et un champ manquant", async () => {
    const r = dataOf(await createTenantByAdmin(adminId, input({ start: "ACTIVE", withVoucher: "" })));
    const t = await platformDb.tenant.findUniqueOrThrow({ where: { id: r.tenantId }, include: { paymentVouchers: true } });
    expect(t.status).toBe("ACTIVE");
    expect(t.paymentVouchers).toHaveLength(0);
    expect(code(await createTenantByAdmin((await createUserFixture()).id, input()))).toBe("FORBIDDEN");
    expect(code(await createTenantByAdmin(adminId, input({ legalName: "" })))).toBe("VALIDATION");
  });

  it("activation et désactivation manuelles, tracées dans le journal", async () => {
    const { tenantId } = await adminContext();
    await platformDb.tenant.update({ where: { id: tenantId }, data: { trialEndsAt: new Date(Date.now() - 86_400_000) } });
    dataOf(await setTenantActive(adminId, { tenantId, active: "true" }));
    expect((await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } })).status).toBe("ACTIVE");
    expect(code(await setTenantActive(adminId, { tenantId, active: "", reason: "x" }))).toBe("VALIDATION"); // motif obligatoire
    dataOf(await setTenantActive(adminId, { tenantId, active: "", reason: "Paiement non reçu" }));
    expect((await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } })).status).toBe("SUSPENDED");
    const logs = await platformDb.auditLog.findMany({ where: { tenantId, action: { in: ["platform.activate", "platform.deactivate"] } } });
    expect(logs).toHaveLength(2);
  });

  it("la liste signale les essais terminés et les abonnements arrivés à échéance", async () => {
    const a = await adminContext();
    await platformDb.tenant.update({ where: { id: a.tenantId }, data: { status: "ACTIVE", paidUntil: new Date(Date.now() - 86_400_000) } });
    const b = await adminContext();
    await platformDb.tenant.update({ where: { id: b.tenantId }, data: { trialEndsAt: new Date(Date.now() - 86_400_000) } });
    const rows = (await listTenants({ page: 1, pageSize: 200 })).rows;
    expect(rows.find((r) => r.id === a.tenantId)?.alert).toBe("renewal_due");
    expect(rows.find((r) => r.id === b.tenantId)?.alert).toBe("trial_over");
  });
});
