import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { runAction } from "@/platform/actions/define-action";
import { declarePaymentSpec, getSubscriptionSpec } from "@/modules/billing/specs";
import { decidePayment, recordPayment } from "@/platform/admin/billing/payments";
import { issueInvoiceForTenant } from "@/platform/admin/billing/issue";
import { resolveContext } from "@/platform/auth/context";
import { platformDb } from "@/platform/admin/db";
import { adminContext, memberContext } from "../helpers/context";
import { createUserFixture } from "../helpers/fixtures";

let adminId: string;
let planId: string;
const day = 86_400_000;
const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);
const today = () => new Date().toISOString().slice(0, 10);

/** A real company (signup) whose trial ended, with one issued invoice of 358.80 TTC. */
async function invoicedCompany() {
  const A = await adminContext();
  await platformDb.tenant.update({ where: { id: A.tenantId }, data: { planId, trialEndsAt: new Date(Date.now() - day) } });
  expect(await issueInvoiceForTenant(A.tenantId, new Date())).toBe("issued");
  const invoice = await platformDb.subscriptionInvoice.findFirstOrThrow({ where: { tenantId: A.tenantId, kind: "INVOICE" } });
  const ctx = await resolveContext({ userId: A.userId, activeTenantId: A.tenantId, ip: null, userAgent: null, locale: "fr" });
  return { ...A, ctx, invoice };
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
  planId = (await platformDb.plan.create({
    data: { code: `PAY_${randomUUID().slice(0, 6).toUpperCase()}`, name: { fr: "Payant" }, limits: { maxUsers: 10, maxBranches: 5, maxWarehouses: 5 }, modules: [], priceMonthlyMad: "299.00" },
  })).id;
});

describe("paiements d'abonnement", () => {
  it("le client voit sa facture et les coordonnées de paiement ; il ne peut pas déclarer sur la facture d'une autre entreprise", async () => {
    const A = await invoicedCompany();
    const B = await invoicedCompany();
    const sub = await runAction(getSubscriptionSpec, A.ctx, {});
    expect(sub.ok && sub.data.invoices.map((i) => i.id)).toEqual([A.invoice.id]);
    expect(sub.ok && sub.data.paymentInstructions?.rib).toBe("011780000012345678901234");
    const r = await runAction(declarePaymentSpec, A.ctx, { invoiceId: B.invoice.id, method: "TRANSFER", reference: "VIR-123", paidOn: today(), amount: "358.80" });
    expect(code(r)).toBe("NOT_FOUND");
  });

  it("déclaration refusée si la date est dans le futur ou le montant nul", async () => {
    const A = await invoicedCompany();
    const r = await runAction(declarePaymentSpec, A.ctx, { invoiceId: A.invoice.id, method: "CHEQUE", reference: "CHQ-1", paidOn: "2099-01-01", amount: "0" });
    expect(!r.ok && Object.keys(r.error.fieldErrors ?? {}).sort()).toEqual(["amount", "paidOn"]);
  });

  it("un paiement partiel laisse la facture due ; le complément la solde, prolonge la période et active l'entreprise", async () => {
    const A = await invoicedCompany();
    const p1 = await runAction(declarePaymentSpec, A.ctx, { invoiceId: A.invoice.id, method: "TRANSFER", reference: "VIR-1", paidOn: today(), amount: "200.00" });
    expect(p1.ok).toBe(true);
    expect(code(await decidePayment(adminId, { paymentId: p1.ok ? p1.data.id : "", decision: "VALIDATE" }))).toBe("OK");
    expect((await platformDb.subscriptionInvoice.findUniqueOrThrow({ where: { id: A.invoice.id } })).status).toBe("ISSUED");
    expect(code(await recordPayment(adminId, { invoiceId: A.invoice.id, method: "CHEQUE", reference: "CHQ-77", paidOn: today(), amount: "158.80" }))).toBe("OK");
    const inv = await platformDb.subscriptionInvoice.findUniqueOrThrow({ where: { id: A.invoice.id } });
    const t = await platformDb.tenant.findUniqueOrThrow({ where: { id: A.tenantId } });
    expect(inv.status).toBe("PAID");
    expect(t.status).toBe("ACTIVE");
    expect(t.paidUntil?.toISOString().slice(0, 10)).toBe(inv.periodEnd.toISOString().slice(0, 10));
  });

  it("deux validations simultanées du même paiement : une seule passe, la période n'est prolongée qu'une fois", async () => {
    const A = await invoicedCompany();
    const p = await runAction(declarePaymentSpec, A.ctx, { invoiceId: A.invoice.id, method: "TRANSFER", reference: "VIR-2", paidOn: today(), amount: "358.80" });
    const id = p.ok ? p.data.id : "";
    const results = await Promise.all([decidePayment(adminId, { paymentId: id, decision: "VALIDATE" }), decidePayment(adminId, { paymentId: id, decision: "VALIDATE" })]);
    expect(results.map(code).sort()).toEqual(["CONFLICT", "OK"]);
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, action: "billing.invoice_paid" } })).toBe(1);
  });

  it("une seconde déclaration sur une facture déjà réglée ne peut pas être validée (pas de trop-perçu silencieux)", async () => {
    const A = await invoicedCompany();
    const d = (ref: string) => runAction(declarePaymentSpec, A.ctx, { invoiceId: A.invoice.id, method: "TRANSFER", reference: ref, paidOn: today(), amount: "358.80" });
    const p1 = await d("VIR-A");
    const p2 = await d("VIR-B");
    expect(code(await decidePayment(adminId, { paymentId: p1.ok ? p1.data.id : "", decision: "VALIDATE" }))).toBe("OK");
    const r = await decidePayment(adminId, { paymentId: p2.ok ? p2.data.id : "", decision: "VALIDATE" });
    expect(!r.ok && [r.error.code, r.error.messageKey]).toEqual(["CONFLICT", "errors.invoice_not_payable"]);
    expect((await platformDb.subscriptionPayment.findUniqueOrThrow({ where: { id: p2.ok ? p2.data.id : "" } })).status).toBe("DECLARED");
    expect(code(await decidePayment(adminId, { paymentId: p2.ok ? p2.data.id : "", decision: "REJECT", reason: "Doublon de VIR-A" }))).toBe("OK");
  });

  it("refus : motif obligatoire, la facture reste due et le client voit le motif", async () => {
    const A = await invoicedCompany();
    const p = await runAction(declarePaymentSpec, A.ctx, { invoiceId: A.invoice.id, method: "CHEQUE", reference: "CHQ-9", paidOn: today(), amount: "358.80" });
    const id = p.ok ? p.data.id : "";
    expect(code(await decidePayment(adminId, { paymentId: id, decision: "REJECT" }))).toBe("VALIDATION");
    expect(code(await decidePayment(adminId, { paymentId: id, decision: "REJECT", reason: "Chèque sans provision" }))).toBe("OK");
    const sub = await runAction(getSubscriptionSpec, A.ctx, {});
    expect(sub.ok && sub.data.payments[0]).toMatchObject({ status: "REJECTED", rejectionReason: "Chèque sans provision" });
    expect((await platformDb.subscriptionInvoice.findUniqueOrThrow({ where: { id: A.invoice.id } })).status).toBe("ISSUED");
  });

  it("le comptable voit l'abonnement mais ne peut pas déclarer de paiement", async () => {
    const A = await invoicedCompany();
    const acc = await memberContext(A.tenantId, "accountant");
    expect((await runAction(getSubscriptionSpec, acc.ctx, {})).ok).toBe(true);
    expect(code(await runAction(declarePaymentSpec, acc.ctx, { invoiceId: A.invoice.id, method: "TRANSFER", reference: "VIR-X", paidOn: today(), amount: "1" }))).toBe("FORBIDDEN");
  });
});
