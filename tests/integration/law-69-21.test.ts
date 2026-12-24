import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createCustomerSpec, getCustomerSpec, updateCustomerSpec } from "@/modules/crm/customers/specs";
import { createSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { purchaseSpecs } from "@/modules/purchases/documents/specs";
import { purchaseWorkflow } from "@/modules/purchases/documents/validate";
import { createSupplierPaymentSpec } from "@/modules/purchases/payments/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { salesTransform } from "@/modules/sales/documents/transform";
import { getPaymentLawSettingSpec, updatePaymentLawSettingSpec } from "@/modules/payment-terms/settings";
import { setPurchaseInvoiceDisputeSpec, setSalesInvoiceDisputeSpec, setServiceVerifiedSpec } from "@/modules/payment-terms/invoice-specs";
import { getPaymentDelaysDeclarationSpec } from "@/modules/payment-terms/declaration";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany } from "../helpers/sales";

// Loi 69-21 (BO n° 7204 du 15/06/2023) : départ du délai, décret sectoriel, litige, établissement public, amende et
// déclaration trimestrielle (décision du propriétaire du 24/12/2026 : « ajoute de 1 à 6 en une fois »).
let A: Awaited<ReturnType<typeof salesCompany>>;
const line = (desc = "Prestation spécimen", price = "1000") => ({ productId: undefined, description: desc, unit: "UNIT", quantity: "1", unitPriceHt: price, discountPercent: "0", vatCode: "VAT_20" });

beforeAll(async () => { A = await salesCompany(); });

describe("paramètres de la loi : chiffre d'affaires et décret sectoriel", () => {
  it("sans chiffre d'affaires : non renseigné, plafond de 120 jours", async () => {
    expect(dataOf(await runAction(getPaymentLawSettingSpec, A.ctx, {}))).toMatchObject({ bracket: null, maxConventionDays: 120, certifier: null });
  });

  it("un délai de 150 jours est refusé sans décret sectoriel, accepté avec, et le décret exige l'engagement de responsabilité", async () => {
    const base = { kind: "INDIVIDUAL", name: "Client spécimen 150", billingAddress: "1 rue spécimen", billingCity: "Rabat", paymentTermDays: "150", paymentTermMode: "DECLARED", acceptResponsibility: "on" };
    const refused = await runAction(createCustomerSpec, A.ctx, base);
    expect(refused.ok ? null : refused.error.fieldErrors?.paymentTermDays).toEqual(["errors.payment_term_max"]);
    const noAck = await runAction(updatePaymentLawSettingSpec, A.ctx, { annualTurnoverHt: "30000000", turnoverYear: "2025", sectorDecreeRef: "Décret spécimen n° 0.00.000", sectorMaxDays: "150" });
    expect(noAck.ok ? null : noAck.error.fieldErrors?.acceptSectorResponsibility).toEqual(["errors.payment_term_responsibility_required"]);
    const s = dataOf(await runAction(updatePaymentLawSettingSpec, A.ctx, { annualTurnoverHt: "30000000", turnoverYear: "2025", sectorDecreeRef: "Décret spécimen n° 0.00.000", sectorMaxDays: "150", acceptSectorResponsibility: "on" }));
    expect(s).toMatchObject({ bracket: "T10_50", maxConventionDays: 150, certifier: "ACCOUNTANT" });
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, base)).id;
    expect((await platformDb.customer.findUniqueOrThrow({ where: { id: c } })).paymentTermDays).toBe(150);
    const over = await runAction(createCustomerSpec, A.ctx, { ...base, name: "Client spécimen 160", paymentTermDays: "160" });
    expect(over.ok ? null : over.error.fieldErrors?.paymentTermDays).toEqual(["errors.payment_term_sector_max"]);
    const audit = await platformDb.auditLog.findFirst({ where: { tenantId: A.tenantId, action: "company.payment_law_update" }, orderBy: { at: "desc" } });
    expect(audit?.after).toMatchObject({ sectorMaxDays: 150, sectorResponsibility: true });
  });

  it("retrait du décret : la base refuse de nouveau plus de 120 jours ; seul un administrateur modifie ces paramètres", async () => {
    dataOf(await runAction(updatePaymentLawSettingSpec, A.ctx, { annualTurnoverHt: "30000000", turnoverYear: "2025" }));
    await expect(platformDb.$executeRawUnsafe(`UPDATE customer SET payment_term_days = 140, payment_term_mode = 'DECLARED' WHERE tenant_id = '${A.tenantId}' AND name = 'Client spécimen 150'`)).rejects.toThrow(/69-21/);
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(updatePaymentLawSettingSpec, rep.ctx, { annualTurnoverHt: "1" }))).toBe("FORBIDDEN");
    expect(msg(await runAction(updatePaymentLawSettingSpec, A.ctx, { annualTurnoverHt: "1000" }))).toBe("errors.validation");
  });
});

describe("départ du délai sur les factures (art. 78-2)", () => {
  it("facture issue d'un BL du mois précédent : le délai part de la fin du mois du BL", async () => {
    const bl = dataOf(await runAction(salesSpecs.DELIVERY.createDraft, A.ctx, { customerId: A.customer, date: "2026-03-10", lines: [{ productId: A.product, description: "Ciment 35 kg", unit: "UNIT", quantity: "1", unitPriceHt: "80", discountPercent: "0", vatCode: "VAT_20" }] })).id;
    dataOf(await runAction(salesWorkflow.DELIVERY.validate, A.ctx, { id: bl }));
    const inv = dataOf(await runAction(salesTransform.INVOICE, A.ctx, { sourceId: bl })).id;
    const draft = dataOf(await runAction(salesSpecs.INVOICE.get, A.ctx, { id: inv }));
    dataOf(await runAction(salesSpecs.INVOICE.updateDraft, A.ctx, {
      id: inv, customerId: A.customer, date: "2026-04-15", paymentMode: "VIREMENT",
      lines: draft.lines.map((l) => ({ productId: l.productId, description: l.description, unit: l.unit, quantity: l.quantity, unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent, vatCode: l.vatCode, sourceLineId: l.sourceLineId })),
    }));
    dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: inv }));
    const d = dataOf(await runAction(salesSpecs.INVOICE.get, A.ctx, { id: inv }));
    // Client comptant : délai 0 jour.
    expect([d.deliveryDate, d.termStart, d.dueDate]).toEqual(["2026-03-10", "2026-03-31", "2026-03-31"]);
  });

  it("client à facturation périodique : 1er jour du mois suivant ; date de livraison saisie sur la facture", async () => {
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client périodique spécimen", billingAddress: "2 rue spécimen", billingCity: "Fès", paymentTermDays: "30", periodicBilling: "on" })).id;
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id: c })).periodicBilling).toBe(true);
    const inv = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, { customerId: c, date: "2026-05-31", deliveryDate: "2026-05-04", paymentMode: "VIREMENT", lines: [line()] })).id;
    dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: inv }));
    const d = dataOf(await runAction(salesSpecs.INVOICE.get, A.ctx, { id: inv }));
    expect([d.deliveryDate, d.termStart, d.dueDate]).toEqual(["2026-05-04", "2026-06-01", "2026-07-01"]);
  });

  it("établissement public : le constat du service fait déplace le départ et l'échéance ; litige marqué et journalisé", async () => {
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Établissement public spécimen", billingAddress: "3 avenue spécimen", billingCity: "Rabat", paymentTermDays: "60", isPublicEntity: "on" })).id;
    const inv = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, { customerId: c, date: "2026-06-10", deliveryDate: "2026-06-05", paymentMode: "VIREMENT", lines: [line()] })).id;
    dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: inv }));
    expect(dataOf(await runAction(salesSpecs.INVOICE.get, A.ctx, { id: inv })).dueDate).toBe("2026-08-09");
    expect(msg(await runAction(setServiceVerifiedSpec, A.ctx, { id: inv, serviceVerifiedAt: "2026-06-01" }))).toBe("errors.validation");
    expect(dataOf(await runAction(setServiceVerifiedSpec, A.ctx, { id: inv, serviceVerifiedAt: "2026-07-20" }))).toEqual({ termStart: "2026-07-20", dueDate: "2026-09-18" });
    dataOf(await runAction(setSalesInvoiceDisputeSpec, A.ctx, { id: inv, inDispute: "on" }));
    const d = dataOf(await runAction(salesSpecs.INVOICE.get, A.ctx, { id: inv }));
    expect([d.serviceVerifiedAt, d.dueDate, d.inDispute]).toEqual(["2026-07-20", "2026-09-18", true]);
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, entityId: inv, action: { in: ["sales.invoice.service_verified", "sales.invoice.dispute"] } } })).toBe(2);
    // Client ordinaire : pas de constat possible.
    const other = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, { customerId: A.customer, date: "2026-06-10", paymentMode: "VIREMENT", lines: [line()] })).id;
    dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: other }));
    expect(msg(await runAction(setServiceVerifiedSpec, A.ctx, { id: other, serviceVerifiedAt: "2026-07-20" }))).toBe("errors.not_public_entity");
  });

  it("la base refuse toujours toute autre modification d'une facture validée", async () => {
    const inv = await platformDb.salesDocument.findFirstOrThrow({ where: { tenantId: A.tenantId, type: "INVOICE", status: "VALIDATED" } });
    await expect(platformDb.salesDocument.update({ where: { id: inv.id }, data: { notes: "modifiée" } })).rejects.toThrow(/modification interdite/);
    await expect(platformDb.salesDocument.update({ where: { id: inv.id }, data: { inDispute: !inv.inDispute } })).resolves.toBeTruthy();
  });
});

describe("déclaration trimestrielle et amende (art. 78-3 et 78-4) : factures fournisseurs payées en retard", () => {
  let supplier: string;
  let late: string, disputed: string;
  async function purchaseInvoice(ref: string, date: string, price: string) {
    const id = dataOf(await runAction(purchaseSpecs.INVOICE.createDraft, A.ctx, { supplierId: supplier, date, supplierReference: ref, lines: [{ ...line("Fourniture spécimen", price) }] })).id;
    dataOf(await runAction(purchaseWorkflow.INVOICE.validate, A.ctx, { id }));
    return id;
  }

  beforeAll(async () => {
    supplier = dataOf(await runAction(createSupplierSpec, A.ctx, { name: "Fournisseur spécimen 69-21 SARL", ice: "002233445000067", city: "Tanger", address: "4 zone spécimen", rcNumber: "12345", rcCity: "Tanger", paymentTermDays: "30" })).id;
    late = await purchaseInvoice("FS-1", "2026-01-15", "10000"); // 12 000 TTC, échéance 14/02/2026
    await purchaseInvoice("FS-2", "2026-02-20", "5000"); // 6 000 TTC, échéance 22/03/2026
    disputed = await purchaseInvoice("FS-3", "2026-01-20", "2000"); // 2 400 TTC, échéance 19/02/2026
    dataOf(await runAction(setPurchaseInvoiceDisputeSpec, A.ctx, { id: disputed, inDispute: true }));
    dataOf(await runAction(createSupplierPaymentSpec, A.ctx, { supplierId: supplier, date: "2026-04-20", method: "VIREMENT", reference: "VIR-SPEC", amount: "12000", allocations: [{ invoiceId: late, amount: "12000" }] }));
  });

  it("T1 2026 : impayés à la fin du trimestre avec amende provisoire ; facture en litige sans amende", async () => {
    const r = dataOf(await runAction(getPaymentDelaysDeclarationSpec, A.ctx, { year: "2026", quarter: "1" }));
    expect([r.status, r.deadline, r.certifier, r.lateSanction]).toEqual(["SUBJECT", "2026-04-30", "ACCOUNTANT", 12500]);
    const byRef = new Map(r.rows.map((x) => [x.supplierReference, x]));
    // FS-1 : 12 000 TTC impayés au 31/03, échéance 14/02 : 2 mois commencés → 2,25 + 0,85 = 3,10 % → 372,00.
    expect(byRef.get("FS-1")).toMatchObject({ unpaid: "12000.00", paidLate: "0.00", fine: "0.00", provisionalFine: "372.00", fineApplies: true });
    expect(byRef.get("FS-1")!.supplier).toMatchObject({ name: "Fournisseur spécimen 69-21 SARL", ice: "002233445000067", rcNumber: "12345" });
    // FS-2 : échéance 22/03, impayée au 31/03 : 1 mois → 2,25 % de 6 000 = 135,00.
    expect(byRef.get("FS-2")).toMatchObject({ unpaid: "6000.00", provisionalFine: "135.00" });
    expect(byRef.get("FS-3")).toMatchObject({ inDispute: true, fineApplies: false, provisionalFine: "0.00" });
    expect(r.totals).toMatchObject({ invoices: 3, unpaid: "20400.00", provisionalFine: "507.00", fine: "0.00", disputedTtc: "2400.00" });
    expect(r.usesUnverifiedRate).toBe(true);
  });

  it("T2 2026 : paiement tardif du 20/04 avec son amende définitive", async () => {
    const r = dataOf(await runAction(getPaymentDelaysDeclarationSpec, A.ctx, { year: "2026", quarter: "2" }));
    const fs1 = r.rows.find((x) => x.supplierReference === "FS-1")!;
    // Échéance 14/02, payée le 20/04 : 3 mois commencés → 2,25 + 2 × 0,85 = 3,95 % de 12 000 = 474,00.
    expect(fs1).toMatchObject({ paidLate: "12000.00", unpaid: "0.00", fine: "474.00", provisionalFine: "0.00" });
    expect(fs1.parts[0]).toMatchObject({ kind: "PAID_LATE", date: "2026-04-20", months: 3, ratePercent: "3.95", method: "VIREMENT", reference: "VIR-SPEC" });
    expect(r.rows.map((x) => x.supplierReference).sort()).toEqual(["FS-1", "FS-2", "FS-3"]);
  });

  it("entreprise sous 2 000 000 DH : non soumise, aucune amende ; droits sur les achats exigés", async () => {
    dataOf(await runAction(updatePaymentLawSettingSpec, A.ctx, { annualTurnoverHt: "1500000", turnoverYear: "2025" }));
    const r = dataOf(await runAction(getPaymentDelaysDeclarationSpec, A.ctx, { year: "2026", quarter: "2" }));
    expect([r.status, r.totals.fine, r.lateSanction]).toEqual(["EXEMPT", "0.00", 0]);
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(getPaymentDelaysDeclarationSpec, rep.ctx, { year: "2026", quarter: "2" }))).toBe("FORBIDDEN");
    dataOf(await runAction(updatePaymentLawSettingSpec, A.ctx, { annualTurnoverHt: "30000000", turnoverYear: "2025" }));
  });
});

describe("fiches existantes", () => {
  it("la modification d'une fiche client conserve les nouvelles cases", async () => {
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client cases spécimen", billingAddress: "5 rue spécimen", billingCity: "Agadir", isPublicEntity: "on" })).id;
    dataOf(await runAction(updateCustomerSpec, A.ctx, { id: c, kind: "INDIVIDUAL", name: "Client cases spécimen", billingAddress: "5 rue spécimen", billingCity: "Agadir", isPublicEntity: "on", periodicBilling: "on" }));
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id: c }))).toMatchObject({ isPublicEntity: true, periodicBilling: true });
  });
});
