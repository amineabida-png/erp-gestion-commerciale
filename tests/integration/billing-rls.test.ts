import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { withTenant } from "@/platform/db/tenant";
import { platformDb } from "@/platform/admin/db";
import { createTenantFixture } from "../helpers/fixtures";

let A: Awaited<ReturnType<typeof createTenantFixture>>;
let B: Awaited<ReturnType<typeof createTenantFixture>>;
let invoiceA: string, invoiceB: string;

const invoiceData = (tenantId: string, periodStart = new Date("2027-01-01")) => ({
  tenantId, number: `TEST-${randomUUID().slice(0, 12)}`, kind: "INVOICE" as const,
  planCode: "STARTER", planName: { fr: "Starter" },
  periodStart, periodEnd: new Date(periodStart.getTime() + 31 * 86_400_000),
  issuedAt: new Date(), dueAt: new Date(Date.now() + 15 * 86_400_000),
  amountHt: "299.00", vatRate: "20.00", vatAmount: "59.80", amountTtc: "358.80",
  vatRuleId: null, vatRuleStatus: "UNVERIFIED", issuer: { legalName: "Plateforme" }, customer: { legalName: "Client" },
});

beforeAll(async () => {
  A = await createTenantFixture("billA");
  B = await createTenantFixture("billB");
  invoiceA = (await platformDb.subscriptionInvoice.create({ data: invoiceData(A.tenant.id) })).id;
  invoiceB = (await platformDb.subscriptionInvoice.create({ data: invoiceData(B.tenant.id) })).id;
  await platformDb.subscriptionPayment.create({
    data: { tenantId: B.tenant.id, invoiceId: invoiceB, method: "TRANSFER", reference: "VIR-B", paidOn: new Date(), amount: "358.80" },
  });
});

const asA = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant({ tenantId: A.tenant.id, userId: null }, fn);

describe("facturation : isolation", () => {
  it("l'entreprise A ne voit que ses factures et aucun paiement de B", async () => {
    const invoices = await asA((tx) => tx.subscriptionInvoice.findMany());
    expect(invoices.map((i) => i.id)).toEqual([invoiceA]);
    expect(await asA((tx) => tx.subscriptionPayment.findMany())).toEqual([]);
  });

  it("l'application ne peut pas créer de facture", async () => {
    await expect(asA((tx) => tx.subscriptionInvoice.create({ data: invoiceData(A.tenant.id, new Date("2027-05-01")) }))).rejects.toThrow();
  });

  it("le client peut déclarer un paiement sur sa facture, rien d'autre", async () => {
    const base = { invoiceId: invoiceA, method: "TRANSFER" as const, reference: "VIR-A", paidOn: new Date(), amount: "358.80" };
    const ok = await asA((tx) => tx.subscriptionPayment.create({ data: { ...base, tenantId: A.tenant.id } }));
    expect(ok.status).toBe("DECLARED");
    await expect(asA((tx) => tx.subscriptionPayment.create({ data: { ...base, tenantId: A.tenant.id, status: "VALIDATED" } }))).rejects.toThrow();
    await expect(asA((tx) => tx.subscriptionPayment.create({ data: { ...base, tenantId: A.tenant.id, recordedByAdmin: true } }))).rejects.toThrow();
    await expect(asA((tx) => tx.subscriptionPayment.create({ data: { ...base, tenantId: B.tenant.id, invoiceId: invoiceB } }))).rejects.toThrow();
    // Its own tenant_id with another company's invoice: the policy ties the invoice to the company, not only the row.
    await expect(asA((tx) => tx.subscriptionPayment.create({ data: { ...base, tenantId: A.tenant.id, invoiceId: invoiceB } }))).rejects.toThrow();
    await expect(asA((tx) => tx.subscriptionPayment.update({ where: { id: ok.id }, data: { status: "VALIDATED" } }))).rejects.toThrow();
  });

  it("le client lit le profil émetteur de la plateforme mais ne peut pas le modifier", async () => {
    await platformDb.platformSetting.upsert({ where: { id: 1 }, update: {}, create: { id: 1, legalName: "Plateforme SARL" } });
    expect((await asA((tx) => tx.platformSetting.findUnique({ where: { id: 1 } })))?.legalName).toBeTruthy();
    await expect(asA((tx) => tx.platformSetting.update({ where: { id: 1 }, data: { legalName: "Pirate" } }))).rejects.toThrow();
  });
});

describe("facturation : immutabilité", () => {
  it("le montant d'une facture émise ne peut pas changer", async () => {
    await expect(platformDb.subscriptionInvoice.update({ where: { id: invoiceA }, data: { amountTtc: "0.00" } })).rejects.toThrow(/immuable|immutable/i);
  });

  it("transitions : ISSUED→PAID acceptée, PAID→ISSUED refusée, suppression refusée", async () => {
    const id = (await platformDb.subscriptionInvoice.create({ data: invoiceData(A.tenant.id, new Date("2027-03-01")) })).id;
    await platformDb.subscriptionInvoice.update({ where: { id }, data: { status: "PAID", paidAt: new Date() } });
    await expect(platformDb.subscriptionInvoice.update({ where: { id }, data: { status: "ISSUED" } })).rejects.toThrow();
    await expect(platformDb.subscriptionInvoice.delete({ where: { id } })).rejects.toThrow();
  });

  it("une seule facture par entreprise et par période", async () => {
    await expect(platformDb.subscriptionInvoice.create({ data: { ...invoiceData(A.tenant.id) } })).rejects.toThrow();
  });
});
