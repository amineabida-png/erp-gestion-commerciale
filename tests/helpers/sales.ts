import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import type { RequestContext } from "@/platform/auth/context";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { createProductSpec } from "@/modules/catalog/products/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { salesTransform } from "@/modules/sales/documents/transform";
import { adminContext } from "./context";
import { casablancaToday } from "@/platform/fiscal/rates";
import { ensureFiscalStampRules, ensureFiscalVatRules } from "./fixtures";

export const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};
type R = { ok: boolean; error?: { code: string; messageKey?: string } };
export const msg = (r: R) => (r.ok ? "OK" : r.error!.messageKey);
export const code = (r: R) => (r.ok ? "OK" : r.error!.code);

/** A company ready to invoice: VAT and stamp rules, seller identifiers, one individual customer, one product at 80 DH HT. */
export async function salesCompany() {
  await ensureFiscalVatRules();
  await ensureFiscalStampRules();
  const A = await adminContext();
  await platformDb.companyProfile.update({ where: { tenantId: A.tenantId }, data: { ifNumber: "12345678", tpNumber: "25789654" } });
  const customer = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client Comptant", billingAddress: "12 rue Atlas", billingCity: "Casablanca" })).id;
  const product = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "CIM-35", name: "Ciment 35 kg", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "80" })).id;
  return { ...A, customer, product };
}

/** Validated invoice of `quantity` × unitPrice HT at 20 % VAT for the customer. */
export async function validatedInvoice(ctx: RequestContext, customerId: string, productId: string, quantity = "10", unitPriceHt = "80", paymentMode = "ESPECES") {
  const id = dataOf(await runAction(salesSpecs.INVOICE.createDraft, ctx, {
    customerId, date: casablancaToday().toISOString().slice(0, 10), paymentMode,
    lines: [{ productId, description: "Ciment 35 kg", unit: "UNIT", quantity, unitPriceHt, discountPercent: "0", vatCode: "VAT_20" }],
  })).id;
  dataOf(await runAction(salesWorkflow.INVOICE.validate, ctx, { id }));
  return id;
}

/** Validated credit note derived from an invoice (all its lines). */
export async function validatedCreditNote(ctx: RequestContext, invoiceId: string) {
  const id = dataOf(await runAction(salesTransform.CREDIT_NOTE, ctx, { sourceId: invoiceId })).id;
  dataOf(await runAction(salesWorkflow.CREDIT_NOTE.validate, ctx, { id }));
  return id;
}

/** Validated delivery note of `quantity` units of a product (created directly, without an order). */
export async function validatedDelivery(ctx: RequestContext, customerId: string, productId: string, quantity: string) {
  const id = dataOf(await runAction(salesSpecs.DELIVERY.createDraft, ctx, {
    customerId, date: casablancaToday().toISOString().slice(0, 10),
    lines: [{ productId, description: "Livraison", unit: "UNIT", quantity, unitPriceHt: "80", discountPercent: "0", vatCode: "VAT_20" }],
  })).id;
  const res = await runAction(salesWorkflow.DELIVERY.validate, ctx, { id });
  return { id, res };
}
