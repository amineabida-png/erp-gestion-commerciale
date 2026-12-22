import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createCustomerSpec, updateCustomerSpec } from "@/modules/crm/customers/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { adminContext, memberContext } from "../helpers/context";
import { ensureFiscalVatRules } from "../helpers/fixtures";

type R = { ok: boolean; error?: { code: string; messageKey?: string; fieldErrors?: Record<string, string[]> } };
const code = (r: R) => (r.ok ? "OK" : r.error!.code);
const msg = (r: R) => (r.ok ? "OK" : r.error!.messageKey);
const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};

let A: Awaited<ReturnType<typeof adminContext>>;
let customerA: string, companyCustomer: string;
const line = (over: Record<string, unknown> = {}) => ({ description: "Prestation", unit: "UNIT", quantity: "1", unitPriceHt: "100", vatCode: "VAT_20", ...over });
const draft = (over: Record<string, unknown> = {}) => ({ customerId: customerA, date: "2026-12-22", paymentMode: "VIREMENT", lines: [line()], ...over });
const newDraft = async (type: keyof typeof salesSpecs, over: Record<string, unknown> = {}, ctx = A.ctx) => dataOf(await runAction(salesSpecs[type].createDraft, ctx, draft(over))).id;
const completeProfile = (tenantId: string) =>
  platformDb.companyProfile.update({ where: { tenantId }, data: { ifNumber: "12345678", tpNumber: "25789654", rcNumber: "123456", rcCity: "Casablanca", address: "12 bd Zerktouni" } });

beforeAll(async () => {
  await ensureFiscalVatRules();
  A = await adminContext();
  await completeProfile(A.tenantId);
  customerA = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client A", paymentTermDays: "30", billingAddress: "5 rue Atlas", billingCity: "Rabat" })).id;
  companyCustomer = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "COMPANY", name: "Société B2B", ice: "001525362000088", billingAddress: "Zone industrielle", billingCity: "Tanger" })).id;
});

describe("documents de vente : validation", () => {
  it("la validation attribue le numéro suivant de la série, fige client et vendeur, et calcule l'échéance", async () => {
    const first = await newDraft("INVOICE");
    const second = await newDraft("INVOICE");
    expect(dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: first })).number).toBe("FA-2026-00001");
    expect(dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: second })).number).toBe("FA-2026-00002");
    const d = dataOf(await runAction(salesSpecs.INVOICE.get, A.ctx, { id: first }));
    expect(d).toMatchObject({ status: "VALIDATED", dueDate: "2027-01-21" });
    expect(d.customerSnapshot).toMatchObject({ name: "Client A", billingAddress: "5 rue Atlas", billingCity: "Rabat" });
    expect(d.sellerSnapshot).toMatchObject({ ifNumber: "12345678", tpNumber: "25789654" });
    expect(d.sellerSnapshot?.ice).toMatch(/^\d{15}$/);
  });

  it("la fiche client modifiée après validation ne change pas le document", async () => {
    const id = await newDraft("QUOTE");
    await runAction(salesWorkflow.QUOTE.validate, A.ctx, { id });
    await runAction(updateCustomerSpec, A.ctx, { id: customerA, kind: "INDIVIDUAL", name: "Client A renommé", paymentTermDays: "30" });
    expect(dataOf(await runAction(salesSpecs.QUOTE.get, A.ctx, { id })).customerSnapshot).toMatchObject({ name: "Client A" });
    await runAction(updateCustomerSpec, A.ctx, { id: customerA, kind: "INDIVIDUAL", name: "Client A", paymentTermDays: "30", billingAddress: "5 rue Atlas", billingCity: "Rabat" });
  });

  it("deux validations simultanées du même brouillon : une seule réussit, un seul numéro consommé", async () => {
    const id = await newDraft("SALES_ORDER");
    const before = await platformDb.documentSequence.findFirstOrThrow({ where: { tenantId: A.tenantId, docType: "SALES_ORDER" } });
    const results = await Promise.all([runAction(salesWorkflow.SALES_ORDER.validate, A.ctx, { id }), runAction(salesWorkflow.SALES_ORDER.validate, A.ctx, { id })]);
    expect(results.map(code).sort()).toEqual(["CONFLICT", "OK"]);
    expect(results.map(msg)).toContain("errors.already_validated");
    const after = await platformDb.documentSequence.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.nextValue).toBe(before.nextValue + 1);
  });

  it("20 validations simultanées de brouillons distincts : numéros consécutifs sans trou", async () => {
    const ids = await Promise.all(Array.from({ length: 20 }, () => newDraft("DELIVERY")));
    const numbers = (await Promise.all(ids.map((id) => runAction(salesWorkflow.DELIVERY.validate, A.ctx, { id })))).map((r) => dataOf(r).number);
    expect(numbers.sort()).toEqual(Array.from({ length: 20 }, (_, i) => `BL-2026-${String(i + 1).padStart(5, "0")}`));
  });

  it("facture : profil incomplet, client société sans ICE, ligne exonérée sans motif ou document vide → refus sans consommer de numéro", async () => {
    const other = await adminContext();
    const c = dataOf(await runAction(createCustomerSpec, other.ctx, { kind: "INDIVIDUAL", name: "Xavier" })).id;
    const id = dataOf(await runAction(salesSpecs.INVOICE.createDraft, other.ctx, draft({ customerId: c }))).id;
    const seq = await platformDb.documentSequence.findFirstOrThrow({ where: { tenantId: other.tenantId, docType: "INVOICE" } });
    expect(msg(await runAction(salesWorkflow.INVOICE.validate, other.ctx, { id }))).toBe("errors.seller_profile_incomplete");
    expect((await platformDb.documentSequence.findUniqueOrThrow({ where: { id: seq.id } })).nextValue).toBe(seq.nextValue);

    await platformDb.customer.update({ where: { id: companyCustomer }, data: { ice: null } });
    const noIce = await newDraft("INVOICE", { customerId: companyCustomer });
    expect(msg(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: noIce }))).toBe("errors.customer_ice_required");
    await platformDb.customer.update({ where: { id: companyCustomer }, data: { ice: "001525362000088" } });
    expect(code(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: noIce }))).toBe("OK");

    const exempt = await newDraft("INVOICE", { lines: [line({ vatCode: "VAT_EXEMPT" })] });
    expect(msg(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: exempt }))).toBe("errors.exemption_reason_required");
    const exemptOk = await newDraft("INVOICE", { lines: [line({ vatCode: "VAT_EXEMPT", vatExemptionReason: "Exonéré — art. 91-I-A-1° du CGI" })] });
    expect(code(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: exemptOk }))).toBe("OK");

    const empty = await newDraft("INVOICE", { lines: [] });
    expect(msg(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: empty }))).toBe("errors.empty_document");
  });

  it("un taux qui ne correspond plus au référentiel à la date du document → validation refusée", async () => {
    // Simulates a rate changed in the referential after the draft was saved, without touching the shared rules.
    const id = await newDraft("QUOTE");
    await platformDb.salesDocumentLine.updateMany({ where: { documentId: id }, data: { vatRate: "14" } });
    expect(msg(await runAction(salesWorkflow.QUOTE.validate, A.ctx, { id }))).toBe("errors.vat_rate_not_applicable");
    const withdrawn = await newDraft("QUOTE");
    await platformDb.salesDocumentLine.updateMany({ where: { documentId: withdrawn }, data: { vatCode: "VAT_RETIRED_TEST" } });
    expect(msg(await runAction(salesWorkflow.QUOTE.validate, A.ctx, { id: withdrawn }))).toBe("errors.vat_rate_not_applicable");
  });

  it("date hors de tout exercice ouvert → refus ; exercice clos → refus", async () => {
    const id = await newDraft("QUOTE", { date: "2031-03-01" });
    expect(msg(await runAction(salesWorkflow.QUOTE.validate, A.ctx, { id }))).toBe("errors.fiscal_year_missing");
    const fy = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: A.tenantId, code: "2026" } });
    await platformDb.fiscalYear.update({ where: { id: fy.id }, data: { status: "CLOSED" } });
    try {
      const id2 = await newDraft("QUOTE");
      expect(msg(await runAction(salesWorkflow.QUOTE.validate, A.ctx, { id: id2 }))).toBe("errors.fiscal_year_closed");
    } finally {
      await platformDb.fiscalYear.update({ where: { id: fy.id }, data: { status: "OPEN" } });
    }
  });

  it("annulation : commande validée → annulée ; brouillon ou facture → refusé ; déjà annulée → refusé", async () => {
    const id = await newDraft("SALES_ORDER");
    expect(msg(await runAction(salesWorkflow.SALES_ORDER.cancel!, A.ctx, { id }))).toBe("errors.document_not_validated");
    await runAction(salesWorkflow.SALES_ORDER.validate, A.ctx, { id });
    expect(code(await runAction(salesWorkflow.SALES_ORDER.cancel!, A.ctx, { id }))).toBe("OK");
    expect(dataOf(await runAction(salesSpecs.SALES_ORDER.get, A.ctx, { id })).status).toBe("CANCELLED");
    expect(msg(await runAction(salesWorkflow.SALES_ORDER.cancel!, A.ctx, { id }))).toBe("errors.document_not_validated");
    expect(salesWorkflow.INVOICE.cancel).toBeUndefined();
  });

  it("le plafond des quantités s'applique à la validation même sans le module de transformation (ce fichier ne l'importe pas)", async () => {
    const order = await newDraft("SALES_ORDER", { lines: [line({ quantity: "5" })] });
    await runAction(salesWorkflow.SALES_ORDER.validate, A.ctx, { id: order });
    const [ol] = dataOf(await runAction(salesSpecs.SALES_ORDER.get, A.ctx, { id: order })).lines;
    const over = await newDraft("DELIVERY", { lines: [line({ quantity: "6" })] });
    await platformDb.salesDocument.update({ where: { id: over }, data: { sourceDocumentId: order } });
    await platformDb.salesDocumentLine.updateMany({ where: { documentId: over }, data: { sourceLineId: ol.id } });
    expect(msg(await runAction(salesWorkflow.DELIVERY.validate, A.ctx, { id: over }))).toBe("errors.quantity_exceeds_remaining");
  });

  it("droits : le commercial ne valide pas une facture ; le comptable oui ; l'audit est écrit", async () => {
    const rep = await memberContext(A.tenantId, "sales_rep");
    const id = await newDraft("INVOICE", {}, rep.ctx);
    expect(code(await runAction(salesWorkflow.INVOICE.validate, rep.ctx, { id }))).toBe("FORBIDDEN");
    const acc = await memberContext(A.tenantId, "accountant");
    expect(code(await runAction(salesWorkflow.INVOICE.validate, acc.ctx, { id }))).toBe("OK");
    const log = await platformDb.auditLog.findFirst({ where: { tenantId: A.tenantId, action: "sales.document.validated", entityId: id } });
    expect(log).not.toBeNull();
  });
});
