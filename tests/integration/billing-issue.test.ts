import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { cancelInvoice, issueDueInvoices, issueInvoiceForTenant } from "@/platform/admin/billing/issue";
import { platformDb } from "@/platform/admin/db";
import { createTenantFixture, createUserFixture } from "../helpers/fixtures";

let adminId: string;
let paidPlanId: string, freePlanId: string;
const day = 86_400_000;

async function billableTenant(planId = paidPlanId) {
  const { tenant } = await createTenantFixture("bill");
  await platformDb.tenant.update({ where: { id: tenant.id }, data: { planId, status: "TRIAL", trialEndsAt: new Date(Date.now() - day) } });
  await platformDb.companyProfile.create({ data: { tenantId: tenant.id, legalName: `Client ${tenant.id.slice(0, 6)}`, ice: "001525362000088", city: "Rabat" } });
  return tenant.id;
}

beforeAll(async () => {
  adminId = (await createUserFixture()).id;
  await platformDb.platformAdmin.create({ data: { userId: adminId } });
  await platformDb.taxRule.upsert({
    where: { code_effectiveFrom: { code: "VAT_20", effectiveFrom: new Date("2026-01-01") } }, update: {},
    create: { code: "VAT_20", ratePercent: "20", label: { fr: "TVA 20 %" }, effectiveFrom: new Date("2026-01-01") },
  });
  // Global settings may have been changed by another test file: always reset them fully.
  await platformDb.platformSetting.upsert({ where: { id: 1 }, update: { legalName: "Plateforme SARL", ice: "001234567000089", taxId: "12345678", rc: "1234", rcCity: "Casablanca", address: "1 rue", city: "Casablanca", bankName: "Banque", rib: "011780000012345678901234", invoiceDueDays: 15 }, create: { id: 1, ...{ legalName: "Plateforme SARL", ice: "001234567000089", taxId: "12345678", rc: "1234", rcCity: "Casablanca", address: "1 rue", city: "Casablanca", bankName: "Banque", rib: "011780000012345678901234", invoiceDueDays: 15 } } });
  paidPlanId = (await platformDb.plan.create({ data: { code: `P_${randomUUID().slice(0, 6).toUpperCase()}`, name: { fr: "Payant" }, limits: {}, modules: [], priceMonthlyMad: "299.00" } })).id;
  freePlanId = (await platformDb.plan.create({ data: { code: `F_${randomUUID().slice(0, 6).toUpperCase()}`, name: { fr: "Gratuit" }, limits: {}, modules: [], priceMonthlyMad: "0" } })).id;
});

describe("émission des factures d'abonnement", () => {
  it("une entreprise en fin d'essai reçoit une facture complète : montants, émetteur, client, échéance, TVA non validée", async () => {
    const tenantId = await billableTenant();
    const r = await issueInvoiceForTenant(tenantId, new Date());
    expect(r).toBe("issued");
    const inv = await platformDb.subscriptionInvoice.findFirstOrThrow({ where: { tenantId } });
    expect(inv.number).toMatch(/^ABO-\d{4}-\d{5}$/);
    expect([inv.amountHt.toFixed(2), inv.vatAmount.toFixed(2), inv.amountTtc.toFixed(2)]).toEqual(["299.00", "59.80", "358.80"]);
    expect(inv.vatRuleStatus).toBe("UNVERIFIED");
    expect(inv.issuer).toMatchObject({ legalName: "Plateforme SARL", ice: "001234567000089" });
    expect(inv.customer).toMatchObject({ ice: "001525362000088" });
    expect(Math.round((inv.dueAt.getTime() - inv.issuedAt.getTime()) / day)).toBe(15);
  });

  it("50 émissions simultanées : numéros distincts et numérotation de l'année sans trou", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) ids.push(await billableTenant());
    await Promise.all(ids.map((id) => issueInvoiceForTenant(id, new Date())));
    const mine = await platformDb.subscriptionInvoice.findMany({ where: { tenantId: { in: ids } }, select: { number: true } });
    expect(new Set(mine.map((m) => m.number)).size).toBe(50);
    const year = mine[0].number.slice(4, 8);
    const all = await platformDb.subscriptionInvoice.findMany({ where: { number: { startsWith: `ABO-${year}-` } }, select: { number: true } });
    const seq = all.map((a) => Number(a.number.slice(9))).sort((a, b) => a - b);
    expect(seq).toEqual(seq.map((_, i) => i + 1));
  });

  it("relancer l'émission ne crée aucun doublon", async () => {
    const tenantId = await billableTenant();
    await issueDueInvoices(adminId, new Date());
    await issueDueInvoices(null, new Date());
    expect(await platformDb.subscriptionInvoice.count({ where: { tenantId } })).toBe(1);
  });

  it("abonnement à 0 MAD : aucune facture, la période est prolongée et l'entreprise devient active", async () => {
    const tenantId = await billableTenant(freePlanId);
    expect(await issueInvoiceForTenant(tenantId, new Date())).toBe("free");
    const t = await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    expect(await platformDb.subscriptionInvoice.count({ where: { tenantId } })).toBe(0);
    expect(t.paidUntil && t.paidUntil.getTime() > Date.now()).toBe(true);
    expect(t.status).toBe("ACTIVE");
  });

  it("une entreprise dont la période payée court encore n'est pas facturée avant les 7 derniers jours", async () => {
    const tenantId = await billableTenant();
    await platformDb.tenant.update({ where: { id: tenantId }, data: { status: "ACTIVE", paidUntil: new Date(Date.now() + 20 * day) } });
    expect(await issueInvoiceForTenant(tenantId, new Date())).toBe("not_due");
  });

  it("avoir : montants opposés, facture annulée, nouvelle émission possible ; une facture payée ne s'annule pas", async () => {
    const tenantId = await billableTenant();
    await issueInvoiceForTenant(tenantId, new Date());
    const inv = await platformDb.subscriptionInvoice.findFirstOrThrow({ where: { tenantId, kind: "INVOICE" } });
    const r = await cancelInvoice(adminId, { invoiceId: inv.id, reason: "Erreur d'abonnement" });
    expect(r.ok).toBe(true);
    const credit = await platformDb.subscriptionInvoice.findFirstOrThrow({ where: { tenantId, kind: "CREDIT_NOTE" } });
    expect(credit.number).toMatch(/^AV-ABO-\d{4}-\d{5}$/);
    expect(credit.amountTtc.toFixed(2)).toBe("-358.80");
    expect(credit.creditedInvoiceId).toBe(inv.id);
    expect((await platformDb.subscriptionInvoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("CANCELLED");
    expect(await issueInvoiceForTenant(tenantId, new Date())).toBe("issued");

    const paid = await platformDb.subscriptionInvoice.findFirstOrThrow({ where: { tenantId, kind: "INVOICE", status: "ISSUED" } });
    await platformDb.subscriptionInvoice.update({ where: { id: paid.id }, data: { status: "PAID", paidAt: new Date() } });
    const c2 = await cancelInvoice(adminId, { invoiceId: paid.id, reason: "Trop tard" });
    expect(c2.ok ? "OK" : c2.error.code).toBe("CONFLICT");
  });

  it("une entreprise suspendue n'est pas facturée", async () => {
    const tenantId = await billableTenant();
    await platformDb.tenant.update({ where: { id: tenantId }, data: { status: "SUSPENDED" } });
    expect(await issueInvoiceForTenant(tenantId, new Date())).toBe("skipped");
  });
});
