import Decimal from "decimal.js";
import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";
import { isModuleEnabled } from "@/platform/tenancy/modules";
import type { StockMoveKind } from "@/generated/prisma/client";

// Weighted average cost after each entry (CGNC, "Méthode du coût moyen pondéré après chaque entrée", p. 214-215):
// the unit cost is recomputed at each entry ((stock value + entry value) / (stock quantity + entry quantity)) and
// values every exit until the next entry. Law 9-88 art. 14: fungible goods at weighted average cost or FIFO.

export const ENTRY_KINDS: readonly StockMoveKind[] = ["OPENING", "RECEIPT", "ADJUSTMENT_IN", "DELIVERY_CANCEL", "RETURN_IN", "POS_CANCEL"];
type Ctx = { tenantId: string; membershipId: string };

export type MoveInput = {
  productId: string; warehouseId: string; kind: StockMoveKind; quantity: Decimal.Value; date: Date; label: string;
  /** Entries: unit cost given (opening, receipt) or the entry value (cancelled delivery); default: current average cost. */
  unitCost?: Decimal.Value; value?: Decimal.Value; salesDocumentId?: string | null; posTicketId?: string | null; reference?: string | null;
  purchaseDocumentId?: string | null;
  /** Exit only: take out what is left instead of refusing (till sale: the goods are already in the customer's hands). */
  clampToStock?: boolean;
};

/**
 * Applies one move to the product's level (row locked) and records it. Refuses an exit larger than the stock, unless
 * `clampToStock`: then only the stock left goes out and `shortage` is the quantity that could not (no move when nothing is left).
 */
export async function applyMove(tx: Tx, ctx: Ctx, m: MoveInput): Promise<{ id: string | null; shortage: Decimal }> {
  await tx.stockLevel.upsert({
    where: { tenantId_productId_warehouseId: { tenantId: ctx.tenantId, productId: m.productId, warehouseId: m.warehouseId } },
    update: {}, create: { tenantId: ctx.tenantId, productId: m.productId, warehouseId: m.warehouseId },
  });
  await tx.$queryRaw`SELECT id FROM stock_level WHERE tenant_id = ${ctx.tenantId}::uuid AND product_id = ${m.productId}::uuid AND warehouse_id = ${m.warehouseId}::uuid FOR UPDATE`;
  const lv = await tx.stockLevel.findUniqueOrThrow({ where: { tenantId_productId_warehouseId: { tenantId: ctx.tenantId, productId: m.productId, warehouseId: m.warehouseId } } });
  const qty0 = new Decimal(lv.quantity.toString());
  const value0 = new Decimal(lv.value.toString());
  const cost0 = new Decimal(lv.unitCost.toString());
  let q = new Decimal(m.quantity);
  let shortage = new Decimal(0);
  if (m.clampToStock && !ENTRY_KINDS.includes(m.kind) && q.gt(qty0)) {
    shortage = q.minus(Decimal.max(qty0, 0));
    q = Decimal.max(qty0, 0);
    if (q.isZero()) return { id: null, shortage };
  }
  let unitCost: Decimal, value: Decimal, qty: Decimal, total: Decimal, cost: Decimal;
  if (ENTRY_KINDS.includes(m.kind)) {
    value = m.value !== undefined ? new Decimal(m.value) : q.times(m.unitCost ?? cost0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    unitCost = m.unitCost !== undefined ? new Decimal(m.unitCost) : value.dividedBy(q).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    qty = qty0.plus(q);
    total = value0.plus(value);
    cost = total.dividedBy(qty).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  } else {
    if (q.gt(qty0)) throw new ActionError("CONFLICT", "errors.stock_insufficient");
    unitCost = cost0;
    // The last unit out takes what is left: the value returns exactly to zero (no rounding residue).
    value = q.equals(qty0) ? value0 : Decimal.min(q.times(cost0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP), value0);
    qty = qty0.minus(q);
    total = value0.minus(value);
    cost = cost0;
  }
  await tx.stockLevel.update({ where: { id: lv.id }, data: { quantity: qty.toFixed(3), value: total.toFixed(2), unitCost: cost.toFixed(4) } });
  const move = await tx.stockMove.create({
    data: {
      tenantId: ctx.tenantId, productId: m.productId, warehouseId: m.warehouseId, date: m.date, kind: m.kind,
      quantity: q.toFixed(3), unitCost: unitCost.toFixed(4), value: value.toFixed(2),
      quantityAfter: qty.toFixed(3), unitCostAfter: cost.toFixed(4), valueAfter: total.toFixed(2),
      salesDocumentId: m.salesDocumentId ?? null, posTicketId: m.posTicketId ?? null, purchaseDocumentId: m.purchaseDocumentId ?? null, reference: m.reference ?? null, label: m.label.slice(0, 200), createdById: ctx.membershipId || null,
    },
    select: { id: true },
  });
  return { id: move.id, shortage };
}

/** Warehouse whose stock is tracked, or null while the company has not set its stock up (or the module is off). */
export async function trackedWarehouse(tx: Tx, tenantId: string): Promise<string | null> {
  if (!(await isModuleEnabled(tx, "inventory"))) return null;
  const s = await tx.tenantSettings.findUnique({ where: { tenantId }, select: { stockWarehouseId: true } });
  return s?.stockWarehouseId ?? null;
}

/** Validated delivery note: the stocked products leave the tracked warehouse at the current average cost. */
export async function stockOutForDelivery(tx: Tx, ctx: Ctx, documentId: string) {
  const warehouseId = await trackedWarehouse(tx, ctx.tenantId);
  if (!warehouseId) return;
  const d = await tx.salesDocument.findUniqueOrThrow({ where: { id: documentId }, include: { lines: { include: { product: { select: { kind: true } } } } } });
  const byProduct = new Map<string, Decimal>();
  for (const l of d.lines) {
    if (l.productId && l.product?.kind === "STOCK") byProduct.set(l.productId, (byProduct.get(l.productId) ?? new Decimal(0)).plus(l.quantity.toString()));
  }
  // Stable order: two deliveries of the same products lock the levels in the same order.
  for (const [productId, quantity] of [...byProduct.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    await applyMove(tx, ctx, { productId, warehouseId, kind: "DELIVERY_OUT", quantity, date: d.date, label: `BL ${d.number}`, salesDocumentId: d.id });
  }
}

/** Cancelled delivery note: each exit comes back with the value it left with. */
export async function stockBackForDelivery(tx: Tx, ctx: Ctx, documentId: string) {
  const outs = await tx.stockMove.findMany({ where: { salesDocumentId: documentId, kind: "DELIVERY_OUT" }, orderBy: { productId: "asc" } });
  for (const o of outs) {
    await applyMove(tx, ctx, {
      productId: o.productId, warehouseId: o.warehouseId, kind: "DELIVERY_CANCEL", quantity: o.quantity.toString(), value: o.value.toString(),
      date: o.date, label: `Annulation ${o.label}`, salesDocumentId: documentId,
    });
  }
}

/**
 * Validated goods receipt: each stocked product enters the tracked warehouse at its purchase cost (line amounts HT after
 * discount), which updates the weighted average cost; the product's purchase price becomes this last cost.
 */
export async function stockInForReceipt(tx: Tx, ctx: Ctx, documentId: string) {
  const warehouseId = await trackedWarehouse(tx, ctx.tenantId);
  if (!warehouseId) return;
  const d = await tx.purchaseDocument.findUniqueOrThrow({ where: { id: documentId }, include: { lines: { include: { product: { select: { kind: true } } } } } });
  const byProduct = new Map<string, { qty: Decimal; value: Decimal }>();
  for (const l of d.lines) {
    if (!l.productId || l.product?.kind !== "STOCK") continue;
    const e = byProduct.get(l.productId) ?? { qty: new Decimal(0), value: new Decimal(0) };
    byProduct.set(l.productId, { qty: e.qty.plus(l.quantity.toString()), value: e.value.plus(l.lineHt.toString()) });
  }
  for (const [productId, { qty, value }] of [...byProduct.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    await applyMove(tx, ctx, { productId, warehouseId, kind: "RECEIPT", quantity: qty, value, date: d.date, label: `BR ${d.number}`, purchaseDocumentId: d.id });
    await tx.product.update({ where: { id: productId }, data: { purchasePriceHt: value.dividedBy(qty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2) } });
  }
}

/** Cancelled goods receipt: the received quantities leave again at the current average cost (refused if already sold). */
export async function stockBackForReceipt(tx: Tx, ctx: Ctx, documentId: string) {
  const ins = await tx.stockMove.findMany({ where: { purchaseDocumentId: documentId, kind: "RECEIPT" }, orderBy: { productId: "asc" } });
  for (const m of ins) {
    await applyMove(tx, ctx, {
      productId: m.productId, warehouseId: m.warehouseId, kind: "RECEIPT_CANCEL", quantity: m.quantity.toString(), date: m.date,
      label: `Annulation ${m.label}`, purchaseDocumentId: documentId,
    });
  }
}
