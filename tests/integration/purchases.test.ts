import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { createRegisterSpec, openSessionSpec } from "@/modules/cash/specs";
import { setStockWarehouseSpec } from "@/modules/inventory/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { createSupplierSpec, getSupplierSpec, listSuppliersSpec, setSupplierActiveSpec } from "@/modules/purchases/suppliers/specs";
import { purchaseSpecs } from "@/modules/purchases/documents/specs";
import { purchaseWorkflow } from "@/modules/purchases/documents/validate";
import { purchaseRemaining, purchaseTransform } from "@/modules/purchases/documents/transform";
import { cancelSupplierPaymentSpec, createSupplierPaymentSpec, listSupplierOpenInvoicesSpec } from "@/modules/purchases/payments/specs";
import { cancelExpenseSpec, createExpenseSpec, listExpensesSpec } from "@/modules/expenses/specs";
import { adminContext, memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
let supplier: string;
let session: string;
let warehouse: string;
const TODAY = casablancaToday().toISOString().slice(0, 10);

const line = (quantity: string, unitPriceHt = "50") => ({ productId: A.product, description: "Ciment 35 kg", unit: "UNIT", quantity, unitPriceHt, discountPercent: "0", vatCode: "VAT_20" });
async function entryOf(sourceType: string, sourceId: string) {
  const e = await platformDb.journalEntry.findUniqueOrThrow({ where: { tenantId_sourceType_sourceId: { tenantId: A.tenantId, sourceType, sourceId } }, include: { lines: { orderBy: { position: "asc" } } } });
  return { journal: e.journal, lines: e.lines.map((l) => `${l.accountCode} ${Number(l.debit) ? `D ${l.debit.toFixed(2)}` : `C ${l.credit.toFixed(2)}`}`), raw: e.lines };
}
const level = () => platformDb.stockLevel.findUnique({ where: { tenantId_productId_warehouseId: { tenantId: A.tenantId, productId: A.product, warehouseId: warehouse } } });
/** Draft created directly (no source), then validated. */
async function validated(type: "ORDER" | "INVOICE", lines: ReturnType<typeof line>[], extra: Record<string, unknown> = {}) {
  const id = dataOf(await runAction(purchaseSpecs[type].createDraft, A.ctx, { supplierId: supplier, date: TODAY, lines, ...extra })).id;
  dataOf(await runAction(purchaseWorkflow[type].validate, A.ctx, { id }));
  return id;
}

beforeAll(async () => {
  A = await salesCompany();
  warehouse = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "DEP1", name: "Dépôt" })).id;
  dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: warehouse }));
  const reg = dataOf(await runAction(createRegisterSpec, A.ctx, { code: "C1", name: "Caisse" })).id;
  session = dataOf(await runAction(openSessionSpec, A.ctx, { registerId: reg, openingAmount: "20000" })).id;
  supplier = dataOf(await runAction(createSupplierSpec, A.ctx, {
    name: "Matériaux Atlas SARL", ice: "001525362000088", city: "Casablanca", bankName: "Banque Exemple", rib: "011 780 0000123456789012 34", paymentTermDays: "60",
  })).id;
});

describe("fournisseurs", () => {
  it("code automatique, RIB sans espaces, lisible par la liste et la fiche", async () => {
    const s = dataOf(await runAction(getSupplierSpec, A.ctx, { id: supplier }));
    expect(s.code).toBe("FRS-000001");
    expect(s.rib).toBe("011780000012345678901234");
    expect(s.paymentTermDays).toBe(60);
    const list = dataOf(await runAction(listSuppliersSpec, A.ctx, { q: "atlas" }));
    expect(list.rows.map((r) => r.id)).toContain(supplier);
  });

  it("même ICE refusé ; RIB de moins de 24 chiffres refusé", async () => {
    const dup = await runAction(createSupplierSpec, A.ctx, { name: "Doublon", ice: "001525362000088" });
    expect(!dup.ok && dup.error.fieldErrors?.ice).toEqual(["errors.ice_taken"]);
    const rib = await runAction(createSupplierSpec, A.ctx, { name: "RIB court", rib: "123" });
    expect(!rib.ok && rib.error.fieldErrors?.rib).toEqual(["errors.rib_format"]);
  });

  it("une autre entreprise ne voit pas le fournisseur", async () => {
    const B = await adminContext();
    expect(code(await runAction(getSupplierSpec, B.ctx, { id: supplier }))).toBe("NOT_FOUND");
  });

  it("un fournisseur archivé n'est plus proposé à l'achat", async () => {
    const s = dataOf(await runAction(createSupplierSpec, A.ctx, { name: "Archivé" })).id;
    dataOf(await runAction(setSupplierActiveSpec, A.ctx, { id: s, active: false }));
    const r = await runAction(purchaseSpecs.ORDER.createDraft, A.ctx, { supplierId: s, date: TODAY, lines: [line("1")] });
    expect(!r.ok && r.error.fieldErrors?.supplierId).toEqual(["errors.supplier_archived"]);
  });
});

describe("chaîne d'achat : commande → réception → facture → avoir", () => {
  let order: string;
  let receipt: string;
  let invoice: string;

  it("commande validée : numéro CF-, rien en stock", async () => {
    order = await validated("ORDER", [line("10")]);
    const d = dataOf(await runAction(purchaseSpecs.ORDER.get, A.ctx, { id: order }));
    expect(d.number).toMatch(/^CF-\d{4}-00001$/);
    expect(d.totalTtc).toBe("600.00");
    expect(await level()).toBeNull();
  });

  it("réception partielle de 6 : entrée en stock au prix d'achat, reste 4 à recevoir", async () => {
    receipt = dataOf(await runAction(purchaseTransform.RECEIPT, A.ctx, { sourceId: order, lines: [{ sourceLineId: (await runAction(purchaseSpecs.ORDER.get, A.ctx, { id: order }) as { ok: true; data: { lines: { id: string }[] } }).data.lines[0].id, quantity: "6" }] })).id;
    const r = dataOf(await runAction(purchaseWorkflow.RECEIPT.validate, A.ctx, { id: receipt }));
    expect(r.number).toMatch(/^BR-\d{4}-00001$/);
    const lv = await level();
    expect(lv?.quantity.toString()).toBe("6");
    expect(lv?.unitCost.toFixed(2)).toBe("50.00");
    expect(lv?.value.toFixed(2)).toBe("300.00");
    const rest = dataOf(await runAction(purchaseRemaining.ORDER, A.ctx, { id: order }));
    expect(rest.lines[0].remaining.RECEIPT).toBe("4");
  });

  it("facture fournisseur : numéro du fournisseur obligatoire, puis écriture d'achat 6111 / 34552 / 4411", async () => {
    invoice = dataOf(await runAction(purchaseTransform.INVOICE, A.ctx, { sourceId: receipt })).id;
    expect(msg(await runAction(purchaseWorkflow.INVOICE.validate, A.ctx, { id: invoice }))).toBe("errors.supplier_reference_required");
    const d = dataOf(await runAction(purchaseSpecs.INVOICE.get, A.ctx, { id: invoice }));
    dataOf(await runAction(purchaseSpecs.INVOICE.updateDraft, A.ctx, {
      id: invoice, supplierId: supplier, date: TODAY, supplierReference: "F-778", paymentMode: "VIREMENT",
      lines: d.lines.map((l) => ({ ...line(l.quantity), sourceLineId: l.sourceLineId })),
    }));
    const v = dataOf(await runAction(purchaseWorkflow.INVOICE.validate, A.ctx, { id: invoice }));
    expect(v.number).toMatch(/^FF-\d{4}-00001$/);
    const e = await entryOf("PURCHASE_INVOICE", invoice);
    expect(e.journal).toBe("HA");
    expect(e.lines).toEqual(["6111 D 300.00", "34552 D 60.00", "4411 C 360.00"]);
    expect(e.raw[2].supplierId).toBe(supplier);
    const after = dataOf(await runAction(purchaseSpecs.INVOICE.get, A.ctx, { id: invoice }));
    expect(after.dueDate).not.toBeNull(); // échéance = date + 60 jours du fournisseur
  });

  it("même numéro de facture chez le même fournisseur : refusé (facture déjà saisie)", async () => {
    const id = dataOf(await runAction(purchaseSpecs.INVOICE.createDraft, A.ctx, { supplierId: supplier, date: TODAY, supplierReference: "f-778", lines: [line("1")] })).id;
    expect(msg(await runAction(purchaseWorkflow.INVOICE.validate, A.ctx, { id }))).toBe("errors.supplier_invoice_duplicate");
  });

  it("réception facturée : annulation refusée ; réception non facturée annulée → le stock ressort", async () => {
    expect(msg(await runAction(purchaseWorkflow.RECEIPT.cancel!, A.ctx, { id: receipt }))).toBe("errors.document_has_derived");
    const r2 = dataOf(await runAction(purchaseTransform.RECEIPT, A.ctx, { sourceId: order })).id; // les 4 restants
    dataOf(await runAction(purchaseWorkflow.RECEIPT.validate, A.ctx, { id: r2 }));
    expect((await level())?.quantity.toString()).toBe("10");
    dataOf(await runAction(purchaseWorkflow.RECEIPT.cancel!, A.ctx, { id: r2 }));
    const lv = await level();
    expect(lv?.quantity.toString()).toBe("6");
    expect(lv?.value.toFixed(2)).toBe("300.00");
  });

  it("avoir fournisseur tiré de la facture : écriture inverse", async () => {
    const cn = dataOf(await runAction(purchaseTransform.CREDIT_NOTE, A.ctx, { sourceId: invoice, lines: [{ sourceLineId: dataOf(await runAction(purchaseSpecs.INVOICE.get, A.ctx, { id: invoice })).lines[0].id, quantity: "1" }] })).id;
    const d = dataOf(await runAction(purchaseSpecs.CREDIT_NOTE.get, A.ctx, { id: cn }));
    dataOf(await runAction(purchaseSpecs.CREDIT_NOTE.updateDraft, A.ctx, {
      id: cn, supplierId: supplier, date: TODAY, supplierReference: "AV-12", lines: d.lines.map((l) => ({ ...line(l.quantity), sourceLineId: l.sourceLineId })),
    }));
    dataOf(await runAction(purchaseWorkflow.CREDIT_NOTE.validate, A.ctx, { id: cn }));
    expect((await entryOf("PURCHASE_CREDIT_NOTE", cn)).lines).toEqual(["4411 D 60.00", "6111 C 50.00", "34552 C 10.00"]);
  });

  it("la fiche de la facture déduit l'avoir du reste à payer, comme le formulaire de paiement", async () => {
    const inv = dataOf(await runAction(purchaseSpecs.INVOICE.get, A.ctx, { id: invoice }));
    const open = dataOf(await runAction(listSupplierOpenInvoicesSpec, A.ctx, { supplierId: supplier })).find((i) => i.id === invoice);
    expect(inv.credited).toBe("60.00");
    expect(inv.remaining).toBe((Number(inv.totalTtc) - 60).toFixed(2));
    expect(open?.remaining).toBe(inv.remaining);
  });
});

describe("paiements fournisseurs", () => {
  let invoice: string;
  beforeAll(async () => {
    invoice = await validated("INVOICE", [line("100")], { supplierReference: "F-900" }); // 5 000 HT, 6 000 TTC
  });

  it("virement : 4411 au débit, 5141 au crédit ; reste à payer diminué", async () => {
    const p = dataOf(await runAction(createSupplierPaymentSpec, A.ctx, { supplierId: supplier, date: TODAY, method: "VIREMENT", reference: "VIR-1", amount: "500", allocations: [{ invoiceId: invoice, amount: "500" }] }));
    expect(p.number).toMatch(/^RF-\d{4}-\d{5}$/);
    const e = await entryOf("SUPPLIER_PAYMENT", p.id);
    expect(e.journal).toBe("BQ");
    expect(e.lines).toEqual(["4411 D 500.00", "5141 C 500.00"]);
    const open = dataOf(await runAction(listSupplierOpenInvoicesSpec, A.ctx, { supplierId: supplier }));
    expect(open.find((i) => i.id === invoice)?.remaining).toBe("5500.00");
  });

  it("espèces : plus de 5 000 DH le même jour chez ce fournisseur → confirmation exigée (CGI art. 11-II et 106-II), sortie de caisse", async () => {
    const input = { supplierId: supplier, date: TODAY, method: "ESPECES", cashSessionId: session, amount: "5001", allocations: [{ invoiceId: invoice, amount: "5001" }] };
    expect(msg(await runAction(createSupplierPaymentSpec, A.ctx, input))).toBe("errors.supplier_cash_limit_ack_required");
    const p = dataOf(await runAction(createSupplierPaymentSpec, A.ctx, { ...input, acknowledgeCashLimit: true }));
    const e = await entryOf("SUPPLIER_PAYMENT", p.id);
    expect(e.journal).toBe("CA");
    expect(e.lines).toEqual(["4411 D 5001.00", "5161 C 5001.00"]);
    const mv = await platformDb.cashMovement.findFirstOrThrow({ where: { supplierPaymentId: p.id } });
    expect(mv.kind).toBe("SUPPLIER_PAYMENT");
    const saved = await platformDb.supplierPayment.findUniqueOrThrow({ where: { id: p.id } });
    expect(saved.cashLimitAcknowledged).toBe(true);
  });

  it("plus que le reste à payer : refusé ; annulation : écriture inverse et la facture redevient due", async () => {
    expect(msg(await runAction(createSupplierPaymentSpec, A.ctx, { supplierId: supplier, date: TODAY, method: "CHEQUE", reference: "CH-1", amount: "600", allocations: [{ invoiceId: invoice, amount: "600" }] }))).toBe("errors.allocation_exceeds_remaining");
    const p = dataOf(await runAction(createSupplierPaymentSpec, A.ctx, { supplierId: supplier, date: TODAY, method: "CHEQUE", reference: "CH-2", amount: "99", allocations: [{ invoiceId: invoice, amount: "99" }] }));
    dataOf(await runAction(cancelSupplierPaymentSpec, A.ctx, { id: p.id, reason: "Chèque perdu" }));
    expect((await entryOf("SUPPLIER_PAYMENT_CANCEL", p.id)).lines).toEqual(["5141 D 99.00", "4411 C 99.00"]);
    const open = dataOf(await runAction(listSupplierOpenInvoicesSpec, A.ctx, { supplierId: supplier }));
    expect(open.find((i) => i.id === invoice)?.remaining).toBe("499.00");
  });
});

describe("dépenses", () => {
  it("électricité par virement, TVA récupérable : 6125 et 34552 au débit, 5141 au crédit", async () => {
    const x = dataOf(await runAction(createExpenseSpec, A.ctx, { date: TODAY, category: "ELECTRICITY_WATER", label: "Facture LYDEC novembre", amountHt: "1000", vatCode: "VAT_20", vatRecoverable: true, method: "VIREMENT", reference: "VIR-9" }));
    expect(x.number).toMatch(/^DE-\d{4}-\d{5}$/);
    const e = await entryOf("EXPENSE", x.id);
    expect(e.journal).toBe("BQ");
    expect(e.lines).toEqual(["6125 D 1000.00", "34552 D 200.00", "5141 C 1200.00"]);
  });

  it("TVA non récupérable : incluse dans la charge", async () => {
    const x = dataOf(await runAction(createExpenseSpec, A.ctx, { date: TODAY, category: "TRAVEL", label: "Repas client", amountHt: "500", vatCode: "VAT_10", vatRecoverable: false, method: "VIREMENT", reference: "VIR-REPAS" }));
    expect((await entryOf("EXPENSE", x.id)).lines).toEqual(["6143 D 550.00", "5141 C 550.00"]);
  });

  it("en espèces : sortie de la caisse ouverte ; annulation avec motif → écriture inverse et retour en caisse", async () => {
    expect(msg(await runAction(createExpenseSpec, A.ctx, { date: TODAY, category: "FUEL", label: "Gasoil", amountHt: "300", vatCode: "VAT_10", method: "ESPECES" }))).toBe("errors.cash_session_required");
    const x = dataOf(await runAction(createExpenseSpec, A.ctx, { date: TODAY, category: "FUEL", label: "Gasoil", amountHt: "300", vatCode: "VAT_10", method: "ESPECES", cashSessionId: session }));
    expect((await entryOf("EXPENSE", x.id)).lines).toEqual(["6125 D 300.00", "34552 D 30.00", "5161 C 330.00"]);
    expect((await platformDb.cashMovement.findFirstOrThrow({ where: { expenseId: x.id } })).kind).toBe("EXPENSE_PAID");
    dataOf(await runAction(cancelExpenseSpec, A.ctx, { id: x.id, reason: "Saisie en double" }));
    expect((await entryOf("EXPENSE_CANCEL", x.id)).lines).toEqual(["5161 D 330.00", "6125 C 300.00", "34552 C 30.00"]);
    expect((await platformDb.cashMovement.findFirstOrThrow({ where: { expenseId: x.id, kind: "EXPENSE_CANCEL" } })).amount.toFixed(2)).toBe("330.00");
    const list = dataOf(await runAction(listExpensesSpec, A.ctx, {}));
    expect(list.rows.find((r) => r.id === x.id)?.status).toBe("CANCELLED");
  });

  it("espèces de plus de 5 000 DH TTC : confirmation exigée (CGI art. 11-II et 106-II)", async () => {
    const input = { date: TODAY, category: "RENT", label: "Loyer décembre", amountHt: "5000", vatCode: "VAT_20", method: "ESPECES", cashSessionId: session };
    expect(msg(await runAction(createExpenseSpec, A.ctx, input))).toBe("errors.supplier_cash_limit_ack_required");
    expect(code(await runAction(createExpenseSpec, A.ctx, { ...input, acknowledgeCashLimit: true }))).toBe("OK");
  });
});

describe("droits", () => {
  it("utilisateur simple : aucun achat ; responsable des stocks : réceptionne mais ne valide pas de facture", async () => {
    const basic = await memberContext(A.tenantId, "basic_user");
    expect(code(await runAction(purchaseSpecs.ORDER.createDraft, basic.ctx, { supplierId: supplier, date: TODAY, lines: [line("1")] }))).toBe("FORBIDDEN");
    const stock = await memberContext(A.tenantId, "stock_manager");
    const order = await validated("ORDER", [line("2")]);
    const rc = dataOf(await runAction(purchaseTransform.RECEIPT, stock.ctx, { sourceId: order })).id;
    expect(code(await runAction(purchaseWorkflow.RECEIPT.validate, stock.ctx, { id: rc }))).toBe("OK");
    const inv = dataOf(await runAction(purchaseSpecs.INVOICE.createDraft, A.ctx, { supplierId: supplier, date: TODAY, supplierReference: "F-1000", lines: [line("1")] })).id;
    expect(code(await runAction(purchaseWorkflow.INVOICE.validate, stock.ctx, { id: inv }))).toBe("FORBIDDEN");
  });
});
