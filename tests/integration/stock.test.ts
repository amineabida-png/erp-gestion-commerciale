import { beforeAll, describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createProductSpec } from "@/modules/catalog/products/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { adjustStockSpec, listStockSpec, recordStockEntrySpec, setStockWarehouseSpec } from "@/modules/inventory/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany, validatedDelivery } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
const level = async (productId: string) => {
  const rows = dataOf(await runAction(listStockSpec, A.ctx, {}));
  return rows.find((r) => r.productId === productId) ?? null;
};
const entry = (input: Record<string, unknown>, ctx = A.ctx) => runAction(recordStockEntrySpec, ctx, input);

beforeAll(async () => {
  A = await salesCompany();
});

describe("stock au coût moyen pondéré après chaque entrée (CGNC p. 214-215)", () => {
  it("tant que l'entrepôt suivi n'est pas choisi, un bon de livraison ne touche pas le stock et les entrées sont refusées", async () => {
    const { res } = await validatedDelivery(A.ctx, A.customer, A.product, "3");
    expect(res.ok).toBe(true);
    expect(await platformDb.stockMove.count({ where: { tenantId: A.tenantId } })).toBe(0);
    expect(msg(await entry({ kind: "OPENING", productId: A.product, quantity: "1", unitCost: "1" }))).toBe("errors.stock_not_configured");
  });

  it("entrées, sortie au BL, nouvelle entrée : coût recalculé à chaque entrée, sorties au coût en vigueur", async () => {
    const wh = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "DEP1", name: "Dépôt central" })).id;
    dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: wh }));
    dataOf(await entry({ kind: "OPENING", productId: A.product, quantity: "10", unitCost: "50" }));
    expect(await level(A.product)).toMatchObject({ quantity: "10.000", unitCost: "50.0000", value: "500.00" });
    dataOf(await entry({ kind: "RECEIPT", productId: A.product, quantity: "10", unitCost: "62", reference: "BL-FRS-77" }));
    expect(await level(A.product)).toMatchObject({ quantity: "20.000", unitCost: "56.0000", value: "1120.00" }); // (500 + 620) / 20
    const { res } = await validatedDelivery(A.ctx, A.customer, A.product, "4");
    expect(res.ok).toBe(true);
    expect(await level(A.product)).toMatchObject({ quantity: "16.000", unitCost: "56.0000", value: "896.00" }); // sortie 4 × 56
    dataOf(await entry({ kind: "RECEIPT", productId: A.product, quantity: "4", unitCost: "61" }));
    expect(await level(A.product)).toMatchObject({ quantity: "20.000", unitCost: "57.0000", value: "1140.00" }); // (896 + 244) / 20
  });

  it("stock insuffisant : le bon de livraison n'est pas validé ; l'annulation d'un BL fait rentrer la valeur sortie", async () => {
    const before = await level(A.product);
    const { id, res } = await validatedDelivery(A.ctx, A.customer, A.product, "21");
    expect(msg(res)).toBe("errors.stock_insufficient");
    expect((await platformDb.salesDocument.findUniqueOrThrow({ where: { id } })).status).toBe("DRAFT");
    expect(await level(A.product)).toEqual(before);

    const dl = await validatedDelivery(A.ctx, A.customer, A.product, "5");
    expect(await level(A.product)).toMatchObject({ quantity: "15.000", value: "855.00" }); // 1140 − 5 × 57
    dataOf(await runAction(salesWorkflow.DELIVERY.cancel!, A.ctx, { id: dl.id }));
    expect(await level(A.product)).toMatchObject({ quantity: "20.000", unitCost: "57.0000", value: "1140.00" });
    const back = await platformDb.stockMove.findFirstOrThrow({ where: { salesDocumentId: dl.id, kind: "DELIVERY_CANCEL" } });
    expect(back.value.toFixed(2)).toBe("285.00");
  });

  it("ajustement d'inventaire : écart sorti ou entré au coût moyen, motif obligatoire", async () => {
    expect(code(await runAction(adjustStockSpec, A.ctx, { productId: A.product, countedQuantity: "18", reason: "" }))).toBe("VALIDATION");
    dataOf(await runAction(adjustStockSpec, A.ctx, { productId: A.product, countedQuantity: "18", reason: "Casse constatée" }));
    expect(await level(A.product)).toMatchObject({ quantity: "18.000", value: "1026.00" }); // 1140 − 2 × 57
    expect(msg(await runAction(adjustStockSpec, A.ctx, { productId: A.product, countedQuantity: "18", reason: "Rien" }))).toBe("errors.stock_no_difference");
  });

  it("une sortie de tout le stock ramène la valeur exactement à zéro (pas de reste d'arrondi)", async () => {
    const p = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "VIS-6", name: "Vis 6 mm", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "1" })).id;
    dataOf(await entry({ kind: "OPENING", productId: p, quantity: "3", unitCost: "0.10" }));
    dataOf(await entry({ kind: "RECEIPT", productId: p, quantity: "4", unitCost: "0.15" })); // (0,30 + 0,60) / 7 = 0,1286
    dataOf(await runAction(adjustStockSpec, A.ctx, { productId: p, countedQuantity: "0", reason: "Inventaire" }));
    expect(await level(p)).toMatchObject({ quantity: "0.000", value: "0.00" });
  });

  it("propriété : après 80 mouvements aléatoires, stock = Σ entrées − Σ sorties en quantité comme en valeur", async () => {
    const p = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "PROP-1", name: "Article test", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "10" })).id;
    let seed = 20261226;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    for (let i = 0; i < 80; i++) {
      const lv = await level(p);
      const qty = Number(lv?.quantity ?? 0);
      if (qty < 1 || rnd(3) > 0) dataOf(await entry({ kind: "RECEIPT", productId: p, quantity: String(1 + rnd(9)) + (rnd(2) ? ".5" : ""), unitCost: `${1 + rnd(40)}.${rnd(100)}` }));
      else dataOf(await runAction(adjustStockSpec, A.ctx, { productId: p, countedQuantity: String(rnd(Math.floor(qty))), reason: "Comptage aléatoire" }));
    }
    const moves = await platformDb.stockMove.findMany({ where: { tenantId: A.tenantId, productId: p }, orderBy: { createdAt: "asc" } });
    const IN = ["OPENING", "RECEIPT", "ADJUSTMENT_IN", "DELIVERY_CANCEL", "RETURN_IN"];
    const sign = (k: string) => (IN.includes(k) ? 1 : -1);
    const q = moves.reduce((a, m) => a.plus(new Decimal(m.quantity.toString()).times(sign(m.kind))), new Decimal(0));
    const v = moves.reduce((a, m) => a.plus(new Decimal(m.value.toString()).times(sign(m.kind))), new Decimal(0));
    const lv = (await level(p))!;
    expect(lv.quantity).toBe(q.toFixed(3));
    expect(lv.value).toBe(v.toFixed(2));
    expect(moves.at(-1)!.quantityAfter.toFixed(3)).toBe(lv.quantity);
    expect(moves.at(-1)!.valueAfter.toFixed(2)).toBe(lv.value);
  });

  it("services : un BL de service ne bouge pas le stock ; un service ne s'entre pas en stock", async () => {
    const s = dataOf(await runAction(createProductSpec, A.ctx, { kind: "SERVICE", reference: "POSE", name: "Pose", unit: "HOUR", vatCode: "VAT_20", salePriceHt: "100" })).id;
    const before = await platformDb.stockMove.count({ where: { tenantId: A.tenantId } });
    expect((await validatedDelivery(A.ctx, A.customer, s, "2")).res.ok).toBe(true);
    expect(await platformDb.stockMove.count({ where: { tenantId: A.tenantId } })).toBe(before);
    expect(msg(await entry({ kind: "RECEIPT", productId: s, quantity: "1", unitCost: "1" }))).toBe("errors.product_not_stocked");
  });

  it("en base : un mouvement ne se modifie ni ne se supprime ; droits : le commercial consulte sans saisir", async () => {
    const m = await platformDb.stockMove.findFirstOrThrow({ where: { tenantId: A.tenantId } });
    await expect(platformDb.stockMove.update({ where: { id: m.id }, data: { label: "x" } })).rejects.toThrow();
    await expect(platformDb.stockMove.delete({ where: { id: m.id } })).rejects.toThrow();
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect((await runAction(listStockSpec, rep.ctx, {})).ok).toBe(true);
    expect(code(await entry({ kind: "RECEIPT", productId: A.product, quantity: "1", unitCost: "1" }, rep.ctx))).toBe("FORBIDDEN");
  });
});
