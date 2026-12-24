import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { casablancaToday } from "@/platform/fiscal/rates";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { createPaymentSpec } from "@/modules/sales/payments/specs";
import { recordStockEntrySpec, setStockWarehouseSpec } from "@/modules/inventory/specs";
import { getAgingReportSpec, getSalesReportSpec } from "@/modules/reports/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, salesCompany, validatedCreditNote, validatedDelivery, validatedInvoice } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
const TODAY = casablancaToday().toISOString().slice(0, 10);
const FIRST = `${TODAY.slice(0, 7)}-01`;
const backdated = TODAY !== FIRST;
const period = { from: FIRST, to: TODAY };

beforeAll(async () => {
  A = await salesCompany();
  const wh = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "DEP1", name: "Dépôt" })).id;
  dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: wh }));
  dataOf(await runAction(recordStockEntrySpec, A.ctx, { kind: "OPENING", productId: A.product, quantity: "20", unitCost: "50" }));
  const big = await validatedInvoice(A.ctx, A.customer, A.product); // 10 × 80 = 800 HT, 960 TTC
  const small = await validatedInvoice(A.ctx, A.customer, A.product, "1");
  await validatedCreditNote(A.ctx, small); // net 0
  dataOf((await validatedDelivery(A.ctx, A.customer, A.product, "4")).res); // coût 4 × 50 = 200
  dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: A.customer, date: TODAY, method: "VIREMENT", reference: "V1", amount: "500", allocations: [{ invoiceId: big, amount: "500" }] }));
  if (backdated) {
    const late = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client en retard", billingAddress: "1 rue", billingCity: "Fès", paymentTermDays: "0" })).id;
    const id = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, {
      customerId: late, date: FIRST, paymentMode: "VIREMENT",
      lines: [{ productId: A.product, description: "Ciment", unit: "UNIT", quantity: "5", unitPriceHt: "80", discountPercent: "0", vatCode: "VAT_20" }],
    })).id;
    dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id })); // 400 HT, 480 TTC, échue
  }
});

describe("rapports de ventes", () => {
  it("par produit : quantité, CA HT net des avoirs, coût des sorties, marge", async () => {
    const r = dataOf(await runAction(getSalesReportSpec, A.ctx, { ...period, by: "product" }));
    const ht = backdated ? "1200.00" : "800.00";
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ key: A.product, label: "Ciment 35 kg", quantity: backdated ? "15.000" : "10.000", ht, cost: "200.00" });
    expect(r.total).toMatchObject({ ht, cost: "200.00", margin: backdated ? "1000.00" : "600.00", marginPercent: backdated ? "83.3" : "75.0" });
    // 10 (ou 15) facturés, 4 seulement sortis du stock : la marge est surestimée et le rapport le signale.
    expect(r.uncostedProducts).toBe(1);
    expect(dataOf(await runAction(getSalesReportSpec, A.ctx, { from: "2020-01-01", to: "2020-01-31", by: "product" })).uncostedProducts).toBe(0);
  });

  it("par client, par mois, par famille : même total que le tableau de bord", async () => {
    const byCustomer = dataOf(await runAction(getSalesReportSpec, A.ctx, { ...period, by: "customer" }));
    expect(byCustomer.rows.find((x) => x.key === A.customer)).toMatchObject({ label: "Client Comptant", ht: "800.00", cost: "200.00" });
    const byMonth = dataOf(await runAction(getSalesReportSpec, A.ctx, { ...period, by: "month" }));
    expect(byMonth.rows.map((x) => [x.key, x.ht])).toEqual([[TODAY.slice(0, 7), backdated ? "1200.00" : "800.00"]]);
    const byFamily = dataOf(await runAction(getSalesReportSpec, A.ctx, { ...period, by: "category" }));
    expect(byFamily.rows.map((x) => x.key)).toEqual(["none"]);
  });

  it("période vide ou inversée ; droits : sans « coûts », pas de marge ; sans « rapports », refusé", async () => {
    expect(dataOf(await runAction(getSalesReportSpec, A.ctx, { from: "2020-01-01", to: "2020-01-31", by: "product" })).rows).toEqual([]);
    const bad = await runAction(getSalesReportSpec, A.ctx, { from: TODAY, to: "2020-01-01", by: "product" });
    expect(bad.ok ? null : bad.error.fieldErrors?.to).toEqual(["errors.period_order"]);
    const director = await memberContext(A.tenantId, "sales_director");
    const r = dataOf(await runAction(getSalesReportSpec, director.ctx, { ...period, by: "product" }));
    expect(r.showMargin).toBe(false);
    expect(r.rows[0]).toMatchObject({ cost: null, margin: null });
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(getSalesReportSpec, rep.ctx, { ...period, by: "product" }))).toBe("FORBIDDEN");
  });
});

describe("ancienneté des créances et des dettes", () => {
  it("reste dû par client et par tranche de retard", async () => {
    const r = dataOf(await runAction(getAgingReportSpec, A.ctx, { side: "receivables" }));
    expect(r.rows.find((x) => x.partyId === A.customer)).toMatchObject({ invoices: 1, notDue: "460.00", total: "460.00" });
    if (backdated) {
      const late = r.rows.find((x) => x.name === "Client en retard")!;
      expect(late.total).toBe("480.00");
      expect(late.notDue).toBe("0.00");
    }
    expect(r.total.total).toBe(backdated ? "940.00" : "460.00");
  });

  it("dettes fournisseurs : vide sans facture ; refusé sans droit sur les achats", async () => {
    expect(dataOf(await runAction(getAgingReportSpec, A.ctx, { side: "payables" })).rows).toEqual([]);
    const director = await memberContext(A.tenantId, "sales_director");
    expect(code(await runAction(getAgingReportSpec, director.ctx, { side: "payables" }))).toBe("FORBIDDEN");
  });
});
