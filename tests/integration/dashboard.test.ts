import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { casablancaToday } from "@/platform/fiscal/rates";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { createPaymentSpec } from "@/modules/sales/payments/specs";
import { recordStockEntrySpec, setStockWarehouseSpec } from "@/modules/inventory/specs";
import { getDashboardSpec } from "@/modules/dashboard/specs";
import { memberContext } from "../helpers/context";
import { dataOf, salesCompany, validatedCreditNote, validatedInvoice } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
const today = casablancaToday();
const TODAY = today.toISOString().slice(0, 10);
const MONTH = TODAY.slice(0, 7);
const FIRST = `${MONTH}-01`;
const backdated = TODAY !== FIRST; // an overdue invoice needs a date before today in the open fiscal year

beforeAll(async () => {
  A = await salesCompany();
  // Customer paying at 0 days: its invoice dated the 1st of the month is overdue today.
  const cash = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client à 0 jour", billingAddress: "1 rue", billingCity: "Fès", paymentTermDays: "0" })).id;
  if (backdated) {
    const id = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, {
      customerId: cash, date: FIRST, paymentMode: "VIREMENT",
      lines: [{ productId: A.product, description: "Ciment", unit: "UNIT", quantity: "5", unitPriceHt: "80", discountPercent: "0", vatCode: "VAT_20" }],
    })).id;
    dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id })); // 400 HT, 480 TTC
  }
  const big = await validatedInvoice(A.ctx, A.customer, A.product); // 800 HT, 960 TTC
  const small = await validatedInvoice(A.ctx, A.customer, A.product, "1"); // 80 HT
  await validatedCreditNote(A.ctx, small); // −80 HT
  dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: A.customer, date: TODAY, method: "VIREMENT", reference: "V1", amount: "500", allocations: [{ invoiceId: big, amount: "500" }] }));
  const wh = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "DEP1", name: "Dépôt" })).id;
  dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: wh }));
  dataOf(await runAction(recordStockEntrySpec, A.ctx, { kind: "OPENING", productId: A.product, quantity: "2", unitCost: "10.25" }));
});

describe("tableau de bord calculé sur les données réelles", () => {
  it("chiffre d'affaires HT du mois et de l'exercice, avoirs déduits ; série des 12 derniers mois", async () => {
    const d = dataOf(await runAction(getDashboardSpec, A.ctx, {}));
    const expected = backdated ? "1200.00" : "800.00";
    expect(d.sales).toMatchObject({ monthHt: expected, yearHt: expected });
    expect(d.sales!.byMonth).toHaveLength(12);
    expect(d.sales!.byMonth.at(-1)).toEqual({ month: MONTH, ht: expected });
  });

  it("créances : reste dû total, factures échues, encaissé du mois", async () => {
    const d = dataOf(await runAction(getDashboardSpec, A.ctx, {}));
    // 960 − 500 + (96 − 96 d'avoir) + 480 échue
    expect(d.receivables).toMatchObject({ total: backdated ? "940.00" : "460.00", collectedMonth: "500.00" });
    if (backdated) expect(d.receivables).toMatchObject({ overdueCount: 1, overdueAmount: "480.00" });
  });

  it("stock valorisé au coût moyen ; masqué sans le droit de voir les coûts", async () => {
    expect(dataOf(await runAction(getDashboardSpec, A.ctx, {})).stock).toEqual({ value: "20.50", products: 1 });
    const rep = await memberContext(A.tenantId, "sales_rep");
    const d = dataOf(await runAction(getDashboardSpec, rep.ctx, {}));
    expect(d.stock).toBeNull();
    expect(d.sales).not.toBeNull();
  });

  it("utilisateur simple : aucun chiffre de vente ni de créance", async () => {
    const basic = await memberContext(A.tenantId, "basic_user");
    const d = dataOf(await runAction(getDashboardSpec, basic.ctx, {}));
    expect([d.sales, d.receivables, d.stock]).toEqual([null, null, null]);
  });
});

describe("tableau de bord et point de vente", () => {
  it("les tickets comptent dans le CA, une facture tirée d'un ticket une seule fois", async () => {
    const { posCompany, sale } = await import("../helpers/pos");
    const { createTicketSpec, invoiceTicketSpec } = await import("@/modules/pos/specs");
    const C = await posCompany("D1");
    dataOf(await runAction(createTicketSpec, C.ctx, sale(C))); // 200 HT
    const t = dataOf(await runAction(createTicketSpec, C.ctx, sale(C, { lines: [{ productId: C.posProduct, quantity: "1", discountPercent: "0" }], cashAmount: "120.00", cashReceived: "120.30" }))); // 100 HT
    dataOf(await runAction(invoiceTicketSpec, C.ctx, { id: t.id, customerId: C.customer }));
    const d = dataOf(await runAction(getDashboardSpec, C.ctx, {}));
    expect(d.sales).toMatchObject({ monthHt: "300.00", yearHt: "300.00" });
    expect(d.receivables).toMatchObject({ total: "0.00", overdueCount: 0 });
  });
});
