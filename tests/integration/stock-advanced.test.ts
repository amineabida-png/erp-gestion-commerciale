import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { createProductSpec, getProductSpec, updateProductSpec } from "@/modules/catalog/products/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { adjustStockSpec, listLotsSpec, listStockSpec, recordStockEntrySpec, setStockWarehouseSpec, getStockOverviewSpec } from "@/modules/inventory/specs";
import { cancelTransferSpec, deleteTransferDraftSpec, getTransferSpec, receiveTransferSpec, saveTransferSpec, shipTransferSpec } from "@/modules/inventory/transfers";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { createSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { purchaseSpecs } from "@/modules/purchases/documents/specs";
import { purchaseWorkflow } from "@/modules/purchases/documents/validate";
import { dataOf, msg, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
let main: string, shop: string, supplier: string;
const TODAY = casablancaToday().toISOString().slice(0, 10);
const entry = (input: Record<string, unknown>) => runAction(recordStockEntrySpec, A.ctx, input);
const stock = async (warehouseId?: string) => dataOf(await runAction(listStockSpec, A.ctx, warehouseId ? { warehouseId } : {}));
const row = async (productId: string, warehouseId?: string) => (await stock(warehouseId)).find((r) => r.productId === productId) ?? null;
const product = async (reference: string, extra: Record<string, unknown> = {}) =>
  dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference, name: `Produit ${reference}`, unit: "UNIT", vatCode: "VAT_20", salePriceHt: "100", ...extra })).id;
const lotLevel = async (productId: string, number: string, warehouseId: string) => {
  const lot = await platformDb.stockLot.findFirstOrThrow({ where: { tenantId: A.tenantId, productId, number } });
  return (await platformDb.stockLotLevel.findFirst({ where: { lotId: lot.id, warehouseId } }))?.quantity.toFixed(3) ?? "0.000";
};
async function delivery(productId: string, quantity: string, extra: Record<string, unknown> = {}) {
  const id = dataOf(await runAction(salesSpecs.DELIVERY.createDraft, A.ctx, {
    customerId: A.customer, date: TODAY, lines: [{ productId, description: "Livraison", unit: "UNIT", quantity, unitPriceHt: "100", discountPercent: "0", vatCode: "VAT_20" }],
  })).id;
  return { id, res: await runAction(salesWorkflow.DELIVERY.validate, A.ctx, { id, ...extra }) };
}
async function receipt(productId: string, quantity: string, unitPriceHt: string, extra: Record<string, unknown> = {}) {
  const id = dataOf(await runAction(purchaseSpecs.RECEIPT.createDraft, A.ctx, {
    supplierId: supplier, date: TODAY, lines: [{ productId, description: "Réception", unit: "UNIT", quantity, unitPriceHt, discountPercent: "0", vatCode: "VAT_20" }],
  })).id;
  return { id, res: await runAction(purchaseWorkflow.RECEIPT.validate, A.ctx, { id, ...extra }) };
}

beforeAll(async () => {
  A = await salesCompany();
  // Plusieurs entrepôts : formule de test sans limite d'entrepôts, avec les modules de la formule de départ.
  const starter = await platformDb.plan.findUniqueOrThrow({ where: { code: "MENSUELLE" } });
  const multi = await platformDb.plan.upsert({
    where: { code: "TEST-MULTI-ENTREPOTS" }, update: { modules: starter.modules },
    create: { code: "TEST-MULTI-ENTREPOTS", name: { fr: "Test", ar: "Test", en: "Test" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: starter.modules, priceMad: "0" },
  });
  await platformDb.tenant.update({ where: { id: A.tenantId }, data: { planId: multi.id } });
  main = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "DEP", name: "Dépôt central" })).id;
  shop = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "MAG", name: "Magasin Maârif" })).id;
  dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: main }));
  supplier = dataOf(await runAction(createSupplierSpec, A.ctx, { name: "Matériaux Atlas SARL", ice: "001525362000088" })).id;
});

describe("plusieurs entrepôts et transferts", () => {
  it("une entrée dans un autre entrepôt garde son propre coût moyen ; la vue « tous » additionne", async () => {
    dataOf(await entry({ kind: "OPENING", productId: A.product, quantity: "10", unitCost: "50" }));
    dataOf(await entry({ kind: "OPENING", productId: A.product, quantity: "10", unitCost: "70", warehouseId: shop }));
    expect(await row(A.product, main)).toMatchObject({ quantity: "10.000", unitCost: "50.0000", value: "500.00" });
    expect(await row(A.product, shop)).toMatchObject({ quantity: "10.000", unitCost: "70.0000", value: "700.00" });
    expect(await row(A.product)).toMatchObject({ quantity: "20.000", unitCost: "60.0000", value: "1200.00" });
    const o = dataOf(await runAction(getStockOverviewSpec, A.ctx, {}));
    expect(o.warehouses.map((w) => [w.code, w.value, w.main])).toEqual([["DEP", "500.00", true], ["MAG", "700.00", false]]);
  });

  it("transfert : expédié (sortie au coût du départ, numéro TR-), reçu (entrée avec la valeur sortie), puis figé", async () => {
    const id = dataOf(await runAction(saveTransferSpec, A.ctx, { fromWarehouseId: main, toWarehouseId: shop, date: TODAY, lines: JSON.stringify([{ productId: A.product, quantity: "4" }]) })).id;
    expect(await row(A.product, main)).toMatchObject({ quantity: "10.000" }); // brouillon : rien ne bouge
    const { number } = dataOf(await runAction(shipTransferSpec, A.ctx, { id }));
    expect(number).toMatch(/^TR-\d{4}-00001$/);
    expect(await row(A.product, main)).toMatchObject({ quantity: "6.000", value: "300.00" });
    expect(await row(A.product, shop)).toMatchObject({ quantity: "10.000" }); // en route
    dataOf(await runAction(receiveTransferSpec, A.ctx, { id }));
    expect(await row(A.product, shop)).toMatchObject({ quantity: "14.000", value: "900.00", unitCost: "64.2857" }); // (700 + 4 × 50) / 14
    expect(await row(A.product)).toMatchObject({ quantity: "20.000", value: "1200.00" });
    expect(dataOf(await runAction(getTransferSpec, A.ctx, { id })).status).toBe("RECEIVED");
    expect(msg(await runAction(cancelTransferSpec, A.ctx, { id }))).toBe("errors.transfer_not_shipped");
    await expect(platformDb.stockTransfer.delete({ where: { id } })).rejects.toThrow();
  });

  it("transfert expédié annulé : la marchandise revient au départ avec la même valeur ; brouillon supprimable ; même entrepôt refusé", async () => {
    const id = dataOf(await runAction(saveTransferSpec, A.ctx, { fromWarehouseId: main, toWarehouseId: shop, date: TODAY, lines: [{ productId: A.product, quantity: "6" }] })).id;
    dataOf(await runAction(shipTransferSpec, A.ctx, { id }));
    expect(await row(A.product, main)).toMatchObject({ quantity: "0.000", value: "0.00" });
    dataOf(await runAction(cancelTransferSpec, A.ctx, { id }));
    expect(await row(A.product, main)).toMatchObject({ quantity: "6.000", value: "300.00" });
    const draft = dataOf(await runAction(saveTransferSpec, A.ctx, { fromWarehouseId: shop, toWarehouseId: main, date: TODAY, lines: [{ productId: A.product, quantity: "1" }] })).id;
    dataOf(await runAction(deleteTransferDraftSpec, A.ctx, { id: draft }));
    expect(await platformDb.stockTransfer.count({ where: { id: draft } })).toBe(0);
    const same = await runAction(saveTransferSpec, A.ctx, { fromWarehouseId: main, toWarehouseId: main, date: TODAY, lines: [{ productId: A.product, quantity: "1" }] });
    expect(same.ok ? null : same.error.fieldErrors?.toWarehouseId).toEqual(["errors.transfer_same_warehouse"]);
    const tooMuch = dataOf(await runAction(saveTransferSpec, A.ctx, { fromWarehouseId: main, toWarehouseId: shop, date: TODAY, lines: [{ productId: A.product, quantity: "99" }] })).id;
    expect(msg(await runAction(shipTransferSpec, A.ctx, { id: tooMuch }))).toBe("errors.stock_insufficient");
  });

  it("livraison et réception dans l'entrepôt choisi ; l'annulation remet le stock où il est sorti", async () => {
    const dl = await delivery(A.product, "2", { warehouseId: shop });
    expect(dl.res.ok).toBe(true);
    expect(await row(A.product, shop)).toMatchObject({ quantity: "12.000" });
    dataOf(await runAction(salesWorkflow.DELIVERY.cancel!, A.ctx, { id: dl.id }));
    expect(await row(A.product, shop)).toMatchObject({ quantity: "14.000", value: "900.00" });
    const br = await receipt(A.product, "5", "60", { warehouseId: shop });
    expect(br.res.ok).toBe(true);
    expect(await row(A.product, shop)).toMatchObject({ quantity: "19.000", value: "1200.00" });
    expect(await row(A.product, main)).toMatchObject({ quantity: "6.000" });
  });

  it("stock minimum : alerte quand le total de tous les entrepôts passe dessous, y compris sans aucun stock", async () => {
    dataOf(await runAction(updateProductSpec, A.ctx, { id: A.product, ...(await productFields(A.product)), minStock: "30" }));
    const empty = await product("VIS-6", { minStock: "100" });
    const alerts = dataOf(await runAction(listStockSpec, A.ctx, { alerts: "1" }));
    expect(alerts.map((r) => r.reference).sort()).toEqual(["CIM-35", "VIS-6"]);
    expect(alerts.find((r) => r.productId === empty)).toMatchObject({ quantity: "0.000", belowMin: true, minStock: "100.000" });
    expect(dataOf(await runAction(getStockOverviewSpec, A.ctx, {})).belowMin).toBe(2);
    dataOf(await runAction(updateProductSpec, A.ctx, { id: A.product, ...(await productFields(A.product)), minStock: "" }));
    expect((await row(A.product))?.belowMin).toBe(false);
  });
});

async function productFields(id: string) {
  const p = dataOf(await runAction(getProductSpec, A.ctx, { id }));
  return { kind: p.kind, reference: p.reference, name: p.name, unit: p.unit, vatCode: p.vatCode, salePriceHt: p.salePriceHt };
}

describe("lots, dates d'expiration et numéros de série", () => {
  let yog: string;
  it("entrée d'un produit suivi par lot : numéro obligatoire ; même lot, même date d'expiration", async () => {
    yog = await product("YAO-1", { tracking: "LOT" });
    expect(msg(await entry({ kind: "OPENING", productId: yog, quantity: "10", unitCost: "5" }))).toBe("errors.lot_required");
    dataOf(await entry({ kind: "OPENING", productId: yog, quantity: "10", unitCost: "5", lotNumber: "L-B", expiryDate: "2027-03-31" }));
    dataOf(await entry({ kind: "OPENING", productId: yog, quantity: "6", unitCost: "5", lotNumber: "L-A", expiryDate: "2027-01-31" }));
    dataOf(await entry({ kind: "OPENING", productId: yog, quantity: "4", unitCost: "5", lotNumber: "L-C" }));
    expect(msg(await entry({ kind: "OPENING", productId: yog, quantity: "1", unitCost: "5", lotNumber: "L-A", expiryDate: "2027-02-28" }))).toBe("errors.lot_expiry_mismatch");
    const lots = dataOf(await runAction(listLotsSpec, A.ctx, { productId: yog }));
    expect(lots.map((l) => [l.number, l.quantity])).toEqual([["L-A", "6.000"], ["L-B", "10.000"], ["L-C", "4.000"]]); // FEFO : sans date en dernier
  });

  it("livraison : répartition FEFO proposée par défaut (premier expiré, premier sorti), annulation par lot", async () => {
    const dl = await delivery(yog, "8");
    expect(dl.res.ok).toBe(true);
    expect([await lotLevel(yog, "L-A", main), await lotLevel(yog, "L-B", main), await lotLevel(yog, "L-C", main)]).toEqual(["0.000", "8.000", "4.000"]);
    dataOf(await runAction(salesWorkflow.DELIVERY.cancel!, A.ctx, { id: dl.id }));
    expect([await lotLevel(yog, "L-A", main), await lotLevel(yog, "L-B", main)]).toEqual(["6.000", "10.000"]);
  });

  it("livraison avec des lots choisis : total exact et lots du produit exigés", async () => {
    const lc = await platformDb.stockLot.findFirstOrThrow({ where: { tenantId: A.tenantId, productId: yog, number: "L-C" } });
    const bad = await delivery(yog, "3", { lots: JSON.stringify([{ productId: yog, lotId: lc.id, quantity: "2" }]) });
    expect(msg(bad.res)).toBe("errors.lots_total_mismatch");
    const ok = await delivery(yog, "3", { lots: JSON.stringify([{ productId: yog, lotId: lc.id, quantity: "3" }]) });
    expect(ok.res.ok).toBe(true);
    expect(await lotLevel(yog, "L-C", main)).toBe("1.000");
    const tooMuch = await delivery(yog, "3", { lots: JSON.stringify([{ productId: yog, lotId: lc.id, quantity: "3" }]) });
    expect(msg(tooMuch.res)).toBe("errors.lot_stock_insufficient");
    expect(msg((await delivery(yog, "999")).res)).toBe("errors.lot_stock_insufficient");
  });

  it("réception d'un produit suivi : lots obligatoires, total exact, valeur répartie par quantité", async () => {
    expect(msg((await receipt(yog, "10", "6")).res)).toBe("errors.lots_total_mismatch");
    const ok = await receipt(yog, "10", "6", { lots: JSON.stringify([{ productId: yog, number: "L-D", expiryDate: "2027-06-30", quantity: "3" }, { productId: yog, number: "L-E", quantity: "7" }]) });
    expect(ok.res.ok).toBe(true);
    const moves = await platformDb.stockMove.findMany({ where: { purchaseDocumentId: ok.id }, orderBy: { quantity: "asc" } });
    expect(moves.map((m) => [m.quantity.toFixed(3), m.value.toFixed(2)])).toEqual([["3.000", "18.00"], ["7.000", "42.00"]]);
  });

  it("transfert d'un lot : le lot change d'entrepôt ; inventaire par lot", async () => {
    const lb = await platformDb.stockLot.findFirstOrThrow({ where: { tenantId: A.tenantId, productId: yog, number: "L-B" } });
    const id = dataOf(await runAction(saveTransferSpec, A.ctx, { fromWarehouseId: main, toWarehouseId: shop, date: TODAY, lines: [{ productId: yog, lotId: lb.id, quantity: "4" }] })).id;
    dataOf(await runAction(shipTransferSpec, A.ctx, { id }));
    dataOf(await runAction(receiveTransferSpec, A.ctx, { id }));
    expect([await lotLevel(yog, "L-B", main), await lotLevel(yog, "L-B", shop)]).toEqual(["6.000", "4.000"]);
    dataOf(await runAction(adjustStockSpec, A.ctx, { productId: yog, warehouseId: shop, lotId: lb.id, countedQuantity: "3", reason: "Pot cassé" }));
    expect(await lotLevel(yog, "L-B", shop)).toBe("3.000");
    expect(msg(await runAction(adjustStockSpec, A.ctx, { productId: yog, countedQuantity: "3", reason: "Comptage" }))).toBe("errors.lot_required");
  });

  it("numéros de série : un par unité, jamais deux fois en stock ; le suivi ne change qu'à stock nul", async () => {
    const tel = await product("TEL-1", { tracking: "SERIAL" });
    expect(msg(await entry({ kind: "OPENING", productId: tel, quantity: "2", unitCost: "900", lotNumber: "SN-1" }))).toBe("errors.serial_quantity_one");
    dataOf(await entry({ kind: "OPENING", productId: tel, quantity: "1", unitCost: "900", lotNumber: "SN-1" }));
    expect(msg(await entry({ kind: "OPENING", productId: tel, quantity: "1", unitCost: "900", lotNumber: "SN-1" }))).toBe("errors.serial_in_stock");
    expect(msg((await delivery(tel, "0.5")).res)).toBe("errors.serial_quantity_integer");
    const change = await runAction(updateProductSpec, A.ctx, { id: tel, ...(await productFields(tel)), tracking: "NONE" });
    expect(msg(change)).toBe("errors.tracking_locked");
    expect((await delivery(tel, "1")).res.ok).toBe(true);
    dataOf(await runAction(updateProductSpec, A.ctx, { id: tel, ...(await productFields(tel)), tracking: "LOT" }));
    expect(dataOf(await runAction(getProductSpec, A.ctx, { id: tel })).tracking).toBe("LOT");
  });
});
