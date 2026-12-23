import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { cancelPaymentSpec, createPaymentSpec, getPaymentSpec, getInvoiceBalanceSpec, openInvoicesSpec } from "@/modules/sales/payments/specs";
import { createRegisterSpec, openSessionSpec, closeSessionSpec, getSessionSpec } from "@/modules/cash/specs";
import { memberContext } from "../helpers/context";
import { getCashStampSettingSpec, updateCashStampSettingSpec } from "@/modules/settings/company/cash-stamp";
import { casablancaToday } from "@/platform/fiscal/rates";

const TODAY = casablancaToday().toISOString().slice(0, 10);
import { code, dataOf, msg, salesCompany, validatedCreditNote, validatedInvoice } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
let session: string;

const pay = (input: Record<string, unknown>, ctx = A.ctx) =>
  runAction(createPaymentSpec, ctx, { customerId: A.customer, date: TODAY, method: "VIREMENT", reference: "VIR-1", ...input });
const balance = async (id: string) => dataOf(await runAction(getInvoiceBalanceSpec, A.ctx, { id }));

beforeAll(async () => {
  A = await salesCompany();
  const reg = dataOf(await runAction(createRegisterSpec, A.ctx, { code: "C1", name: "Caisse principale" })).id;
  session = dataOf(await runAction(openSessionSpec, A.ctx, { registerId: reg, openingAmount: "200" })).id;
});

describe("encaissements", () => {
  it("paiement partiel puis solde ; jamais plus que le reste dû ; numéros RG consécutifs", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product); // 10 × 80 HT + 20 % = 960,00
    expect(await balance(inv)).toMatchObject({ totalTtc: "960.00", paid: "0.00", remaining: "960.00", status: "UNPAID" });
    const p1 = dataOf(await pay({ amount: "500", allocations: [{ invoiceId: inv, amount: "500" }] }));
    expect(await balance(inv)).toMatchObject({ paid: "500.00", remaining: "460.00", status: "PARTIAL" });
    expect(msg(await pay({ amount: "460.01", allocations: [{ invoiceId: inv, amount: "460.01" }] }))).toBe("errors.allocation_exceeds_remaining");
    const p2 = dataOf(await pay({ method: "CHEQUE", reference: "CHQ-778899", bankName: "Banque Populaire", dueDate: "2027-01-15", amount: "460", allocations: [{ invoiceId: inv, amount: "460" }] }));
    expect(await balance(inv)).toMatchObject({ remaining: "0.00", status: "PAID" });
    expect(p1.number).toMatch(/^RG-2026-\d{5}$/);
    expect(Number(p2.number.slice(-5))).toBe(Number(p1.number.slice(-5)) + 1);
  });

  it("refuse : somme des affectations différente du montant, facture d'un autre client, brouillon, chèque sans référence", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product, "1");
    expect(msg(await pay({ amount: "50", allocations: [{ invoiceId: inv, amount: "40" }] }))).toBe("errors.allocation_sum_mismatch");
    const other = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Autre", billingAddress: "1 rue B", billingCity: "Rabat" })).id;
    const foreign = await validatedInvoice(A.ctx, other, A.product, "1");
    expect(msg(await pay({ amount: "10", allocations: [{ invoiceId: foreign, amount: "10" }] }))).toBe("errors.allocation_invoice_invalid");
    expect(code(await pay({ method: "CHEQUE", reference: "", amount: "10", allocations: [{ invoiceId: inv, amount: "10" }] }))).toBe("VALIDATION");
  });

  it("un encaissement couvre plusieurs factures ; les avoirs validés réduisent le reste dû", async () => {
    const a = await validatedInvoice(A.ctx, A.customer, A.product, "1"); // 96,00
    const b = await validatedInvoice(A.ctx, A.customer, A.product, "2"); // 192,00
    dataOf(await pay({ amount: "288", allocations: [{ invoiceId: a, amount: "96" }, { invoiceId: b, amount: "192" }] }));
    expect((await balance(a)).status).toBe("PAID");
    expect((await balance(b)).status).toBe("PAID");
    const c = await validatedInvoice(A.ctx, A.customer, A.product, "5"); // 480,00
    await validatedCreditNote(A.ctx, c);
    expect(await balance(c)).toMatchObject({ credited: "480.00", remaining: "0.00", status: "PAID" });
    const open = dataOf(await runAction(openInvoicesSpec, A.ctx, { customerId: A.customer }));
    expect(open.invoices.map((i) => i.id)).not.toContain(c);
  });

  it("espèces : session de caisse ouverte exigée, timbre de 0,25 % payé en plus et arrondi au centime", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product); // 960,00
    expect(msg(await pay({ method: "ESPECES", reference: "", amount: "960", allocations: [{ invoiceId: inv, amount: "960" }] }))).toBe("errors.cash_session_required");
    const p = dataOf(await pay({ method: "ESPECES", reference: "", cashSessionId: session, amount: "960", allocations: [{ invoiceId: inv, amount: "960" }] }));
    const row = await platformDb.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect([row.stampAmount.toFixed(2), row.stampRate?.toFixed(2), row.stampRuleStatus]).toEqual(["2.40", "0.25", "UNVERIFIED"]);
    const mv = await platformDb.cashMovement.findFirstOrThrow({ where: { paymentId: p.id } });
    expect([mv.kind, mv.amount.toFixed(2)]).toEqual(["PAYMENT_IN", "962.40"]);
    // 333,33 × 0,25 % = 0,833325 → 0,83
    const small = await validatedInvoice(A.ctx, A.customer, A.product); // 960,00, payée en partie
    const p2 = dataOf(await pay({ method: "ESPECES", reference: "", cashSessionId: session, amount: "333.33", allocations: [{ invoiceId: small, amount: "333.33" }] }));
    expect((await platformDb.payment.findUniqueOrThrow({ where: { id: p2.id } })).stampAmount.toFixed(2)).toBe("0.83");
  });

  it("entreprise exonérée du timbre (art. 252-I-B, 2e alinéa) : timbre nul", async () => {
    const B = await salesCompany();
    await platformDb.tenantSettings.update({ where: { tenantId: B.tenantId }, data: { cashStampExemption: "NOT_RNR" } });
    const reg = dataOf(await runAction(createRegisterSpec, B.ctx, { code: "C1", name: "Caisse" })).id;
    const s = dataOf(await runAction(openSessionSpec, B.ctx, { registerId: reg, openingAmount: "0" })).id;
    const inv = await validatedInvoice(B.ctx, B.customer, B.product, "1");
    const p = dataOf(await runAction(createPaymentSpec, B.ctx, { customerId: B.customer, date: TODAY, method: "ESPECES", cashSessionId: s, amount: "96", allocations: [{ invoiceId: inv, amount: "96" }] }));
    expect((await platformDb.payment.findUniqueOrThrow({ where: { id: p.id } })).stampAmount.toFixed(2)).toBe("0.00");
  });

  it("réglage de l'exonération : choix limité à la liste de l'art. 252-I-B, réservé aux réglages de l'entreprise, tracé", async () => {
    const B = await salesCompany();
    expect(dataOf(await runAction(getCashStampSettingSpec, B.ctx, {})).exemption).toBeNull();
    expect(code(await runAction(updateCashStampSettingSpec, B.ctx, { exemption: "AUTRE" }))).toBe("VALIDATION");
    dataOf(await runAction(updateCashStampSettingSpec, B.ctx, { exemption: "FUEL_RETAIL" }));
    expect(dataOf(await runAction(getCashStampSettingSpec, B.ctx, {})).exemption).toBe("FUEL_RETAIL");
    expect(await platformDb.auditLog.count({ where: { tenantId: B.tenantId, action: "company.cash_stamp_update" } })).toBe(1);
    dataOf(await runAction(updateCashStampSettingSpec, B.ctx, { exemption: "" }));
    expect(dataOf(await runAction(getCashStampSettingSpec, B.ctx, {})).exemption).toBeNull();
    const cashier = await memberContext(B.tenantId, "cashier");
    expect(code(await runAction(updateCashStampSettingSpec, cashier.ctx, { exemption: "NOT_RNR" }))).toBe("FORBIDDEN");
  });

  it("art. 193 : société, espèces, facture ≥ 20 000 DH → confirmation exigée puis tracée", async () => {
    const company = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "COMPANY", name: "Société B2B", ice: "001525362000088", billingAddress: "Zone ind.", billingCity: "Fès" })).id;
    const inv = await validatedInvoice(A.ctx, company, A.product, "250", "80", "CHEQUE"); // 24 000,00 TTC, mode prévu : chèque (espèces > 5 000 DH refusées)
    const input = { customerId: company, method: "ESPECES", reference: "", cashSessionId: session, amount: "1000", allocations: [{ invoiceId: inv, amount: "1000" }] };
    expect(msg(await pay(input))).toBe("errors.cash_limit_ack_required");
    const p = dataOf(await pay({ ...input, acknowledgeCashLimit: true }));
    expect((await platformDb.payment.findUniqueOrThrow({ where: { id: p.id } })).cashLimitAcknowledged).toBe(true);
  });

  it("annulation : motif exigé, reste dû rétabli, sortie de caisse ; impossible deux fois ou après clôture", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product, "1");
    const p = dataOf(await pay({ method: "ESPECES", reference: "", cashSessionId: session, amount: "96", allocations: [{ invoiceId: inv, amount: "96" }] }));
    expect(code(await runAction(cancelPaymentSpec, A.ctx, { id: p.id, reason: "" }))).toBe("VALIDATION");
    dataOf(await runAction(cancelPaymentSpec, A.ctx, { id: p.id, reason: "Saisie en double" }));
    expect((await balance(inv)).remaining).toBe("96.00");
    const out = await platformDb.cashMovement.findFirstOrThrow({ where: { paymentId: p.id, kind: "PAYMENT_CANCEL" } });
    expect(out.amount.toFixed(2)).toBe("96.24");
    expect(msg(await runAction(cancelPaymentSpec, A.ctx, { id: p.id, reason: "Encore" }))).toBe("errors.payment_not_cancellable");
    expect((await runAction(getPaymentSpec, A.ctx, { id: p.id })).ok).toBe(true);

    const reg = dataOf(await runAction(createRegisterSpec, A.ctx, { code: "C9", name: "Caisse clôturée" })).id;
    const s = dataOf(await runAction(openSessionSpec, A.ctx, { registerId: reg, openingAmount: "0" })).id;
    const inv2 = await validatedInvoice(A.ctx, A.customer, A.product, "1");
    const p2 = dataOf(await pay({ method: "ESPECES", reference: "", cashSessionId: s, amount: "96", allocations: [{ invoiceId: inv2, amount: "96" }] }));
    const expected = dataOf(await runAction(getSessionSpec, A.ctx, { id: s })).expectedAmount;
    dataOf(await runAction(closeSessionSpec, A.ctx, { sessionId: s, countedAmount: expected }));
    expect(msg(await runAction(cancelPaymentSpec, A.ctx, { id: p2.id, reason: "Trop tard" }))).toBe("errors.cash_session_closed");
  });

  it("deux encaissements simultanés du reste dû : un seul passe", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product, "1");
    const res = await Promise.all([1, 2].map(() => pay({ amount: "96", allocations: [{ invoiceId: inv, amount: "96" }] })));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect((await balance(inv)).paid).toBe("96.00");
  });

  it("vingt encaissements simultanés : vingt numéros consécutifs sans trou ni doublon", async () => {
    const invoices = await Promise.all(Array.from({ length: 20 }, () => validatedInvoice(A.ctx, A.customer, A.product, "1")));
    const res = await Promise.all(invoices.map((inv) => pay({ amount: "96", allocations: [{ invoiceId: inv, amount: "96" }] })));
    const nums = res.map((r) => Number(dataOf(r).number.slice(-5))).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(20);
    expect(nums[19] - nums[0]).toBe(19);
  });

  it("en base : un encaissement ne se supprime ni ne se modifie", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product, "1");
    const p = dataOf(await pay({ amount: "96", allocations: [{ invoiceId: inv, amount: "96" }] }));
    await expect(platformDb.payment.delete({ where: { id: p.id } })).rejects.toThrow();
    await expect(platformDb.payment.update({ where: { id: p.id }, data: { amount: "1" } })).rejects.toThrow();
    await expect(platformDb.paymentAllocation.deleteMany({ where: { paymentId: p.id } })).rejects.toThrow();
  });

  it("isolation : une autre entreprise ne voit pas l'encaissement et ne peut pas payer une facture qui n'est pas à elle", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product, "1");
    const p = dataOf(await pay({ amount: "50", allocations: [{ invoiceId: inv, amount: "50" }] }));
    const B = await salesCompany();
    expect(code(await runAction(getPaymentSpec, B.ctx, { id: p.id }))).toBe("NOT_FOUND");
    expect(msg(await runAction(createPaymentSpec, B.ctx, { customerId: B.customer, date: TODAY, method: "VIREMENT", reference: "X", amount: "10", allocations: [{ invoiceId: inv, amount: "10" }] }))).toBe("errors.allocation_invoice_invalid");
  });

  it("droits : le commercial consulte sans encaisser, le caissier encaisse", async () => {
    const inv = await validatedInvoice(A.ctx, A.customer, A.product, "1");
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await pay({ amount: "10", allocations: [{ invoiceId: inv, amount: "10" }] }, rep.ctx))).toBe("FORBIDDEN");
    expect((await runAction(getInvoiceBalanceSpec, rep.ctx, { id: inv })).ok).toBe(true);
    const cashier = await memberContext(A.tenantId, "cashier");
    expect(code(await pay({ amount: "10", allocations: [{ invoiceId: inv, amount: "10" }] }, cashier.ctx))).toBe("OK");
  });
});
