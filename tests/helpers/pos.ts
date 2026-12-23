import { randomUUID } from "node:crypto";
import { runAction } from "@/platform/actions/define-action";
import { createProductSpec } from "@/modules/catalog/products/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { recordStockEntrySpec, setStockWarehouseSpec } from "@/modules/inventory/specs";
import { createRegisterSpec, openSessionSpec } from "@/modules/cash/specs";
import { dataOf, salesCompany } from "./sales";

export type Company = Awaited<ReturnType<typeof posCompany>>;

/** A company selling at the counter: tracked warehouse, a 100 DH HT product (VAT 20 %) with 10 in stock at 60, an open session. */
export async function posCompany(registerCode = "C1") {
  const A = await salesCompany();
  const wh = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "MAG", name: "Magasin" })).id;
  dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: wh }));
  const product = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "STY-01", name: "Stylo bleu", barcode: "6111000000017", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "100" })).id;
  dataOf(await runAction(recordStockEntrySpec, A.ctx, { kind: "OPENING", productId: product, quantity: "10", unitCost: "60" }));
  const registerId = dataOf(await runAction(createRegisterSpec, A.ctx, { code: registerCode, name: "Comptoir" })).id;
  const sessionId = dataOf(await runAction(openSessionSpec, A.ctx, { registerId, openingAmount: "100" })).id;
  return { ...A, warehouse: wh, posProduct: product, registerId, sessionId };
}

export const sale = (C: Company, over: Record<string, unknown> = {}) => ({
  id: randomUUID(), sessionId: C.sessionId, lines: [{ productId: C.posProduct, quantity: "2", discountPercent: "0" }],
  cashAmount: "240.00", cardAmount: "0", cashReceived: "300", ...over,
});

