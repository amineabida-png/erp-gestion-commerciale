import Decimal from "decimal.js";
import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";
import { isModuleEnabled } from "@/platform/tenancy/modules";
import type { StockMoveKind } from "@/generated/prisma/client";
import { checkLotProducts, entryLot, exitAllocations, type EntryLot, type ExitLot } from "./lots";

// Weighted average cost after each entry (CGNC, "Méthode du coût moyen pondéré après chaque entrée", p. 214-215):
// the unit cost is recomputed at each entry ((stock value + entry value) / (stock quantity + entry quantity)) and
// values every exit until the next entry. Law 9-88 art. 14: fungible goods at weighted average cost or FIFO.

export const ENTRY_KINDS: readonly StockMoveKind[] = ["OPENING", "RECEIPT", "ADJUSTMENT_IN", "DELIVERY_CANCEL", "RETURN_IN", "POS_CANCEL", "TRANSFER_IN", "TRANSFER_CANCEL"];
type Ctx = { tenantId: string; membershipId: string };

export type MoveInput = {
  productId: string; warehouseId: string; kind: StockMoveKind; quantity: Decimal.Value; date: Date; label: string;
  /** Entries: unit cost given (opening, receipt) or the entry value (cancelled delivery); default: current average cost. */
  unitCost?: Decimal.Value; value?: Decimal.Value; salesDocumentId?: string | null; posTicketId?: string | null; reference?: string | null;
  purchaseDocumentId?: string | null;
  transferId?: string | null;
  /** Lot or serial number of the move (products tracked by lot); its quantity per warehouse follows the move. */
  lotId?: string | null;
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
  if (m.lotId) {
    const key = { tenantId_lotId_warehouseId: { tenantId: ctx.tenantId, lotId: m.lotId, warehouseId: m.warehouseId } };
    await tx.stockLotLevel.upsert({ where: key, update: {}, create: { tenantId: ctx.tenantId, lotId: m.lotId, warehouseId: m.warehouseId } });
    await tx.$queryRaw`SELECT id FROM stock_lot_level WHERE tenant_id = ${ctx.tenantId}::uuid AND lot_id = ${m.lotId}::uuid AND warehouse_id = ${m.warehouseId}::uuid FOR UPDATE`;
    const ll = await tx.stockLotLevel.findUniqueOrThrow({ where: key });
    const lq = new Decimal(ll.quantity.toString());
    const entry = ENTRY_KINDS.includes(m.kind);
    if (!entry && q.gt(lq)) throw new ActionError("CONFLICT", "errors.lot_stock_insufficient");
    await tx.stockLotLevel.update({ where: { id: ll.id }, data: { quantity: (entry ? lq.plus(q) : lq.minus(q)).toFixed(3) } });
  }
  await tx.stockLevel.update({ where: { id: lv.id }, data: { quantity: qty.toFixed(3), value: total.toFixed(2), unitCost: cost.toFixed(4) } });
  const move = await tx.stockMove.create({
    data: {
      tenantId: ctx.tenantId, productId: m.productId, warehouseId: m.warehouseId, date: m.date, kind: m.kind,
      quantity: q.toFixed(3), unitCost: unitCost.toFixed(4), value: value.toFixed(2),
      quantityAfter: qty.toFixed(3), unitCostAfter: cost.toFixed(4), valueAfter: total.toFixed(2),
      salesDocumentId: m.salesDocumentId ?? null, posTicketId: m.posTicketId ?? null, purchaseDocumentId: m.purchaseDocumentId ?? null, transferId: m.transferId ?? null, lotId: m.lotId ?? null, reference: m.reference ?? null, label: m.label.slice(0, 200), createdById: ctx.membershipId || null,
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

/** Active warehouse of the company (a chosen one, or the tracked one). */
export async function activeWarehouse(tx: Tx, id: string): Promise<string> {
  const w = await tx.warehouse.findUnique({ where: { id }, select: { id: true, active: true } });
  if (!w || !w.active) throw new ActionError("NOT_FOUND", "errors.notFound", { warehouseId: ["errors.notFound"] });
  return w.id;
}

export type DeliveryStockOptions = { warehouseId?: string; lots?: ExitLot[] };
export type ReceiptStockOptions = { warehouseId?: string; lots?: EntryLot[] };

async function stockedProducts(tx: Tx, ids: string[]) {
  const rows = await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, reference: true, tracking: true } });
  return new Map(rows.map((p) => [p.id, p]));
}

/**
 * Validated delivery note: the stocked products leave the chosen warehouse (tracked one by default) at its average
 * cost; products tracked by lot leave from the chosen lots, or in FEFO order.
 */
export async function stockOutForDelivery(tx: Tx, ctx: Ctx, documentId: string, opts: DeliveryStockOptions = {}) {
  const main = await trackedWarehouse(tx, ctx.tenantId);
  if (!main) return;
  const warehouseId = await activeWarehouse(tx, opts.warehouseId ?? main);
  const d = await tx.salesDocument.findUniqueOrThrow({ where: { id: documentId }, include: { lines: { include: { product: { select: { kind: true } } } } } });
  const byProduct = new Map<string, Decimal>();
  for (const l of d.lines) {
    if (l.productId && l.product?.kind === "STOCK") byProduct.set(l.productId, (byProduct.get(l.productId) ?? new Decimal(0)).plus(l.quantity.toString()));
  }
  const products = await stockedProducts(tx, [...byProduct.keys()]);
  checkLotProducts(opts.lots, new Set([...products.values()].filter((p) => p.tracking !== "NONE").map((p) => p.id)));
  // Stable order: two deliveries of the same products lock the levels in the same order.
  for (const [productId, quantity] of [...byProduct.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const p = products.get(productId)!;
    const base = { productId, warehouseId, kind: "DELIVERY_OUT" as const, date: d.date, label: `BL ${d.number}`, salesDocumentId: d.id };
    if (p.tracking === "NONE") { await applyMove(tx, ctx, { ...base, quantity }); continue; }
    const allocations = await exitAllocations(tx, p, warehouseId, quantity, opts.lots);
    for (const a of allocations.sort((x, y) => x.lotId.localeCompare(y.lotId))) await applyMove(tx, ctx, { ...base, quantity: a.quantity, lotId: a.lotId });
  }
}

/** Cancelled delivery note: each exit comes back, with the value and the lot it left with, where it left from. */
export async function stockBackForDelivery(tx: Tx, ctx: Ctx, documentId: string) {
  const outs = await tx.stockMove.findMany({ where: { salesDocumentId: documentId, kind: "DELIVERY_OUT" }, orderBy: [{ productId: "asc" }, { lotId: "asc" }] });
  for (const o of outs) {
    await applyMove(tx, ctx, {
      productId: o.productId, warehouseId: o.warehouseId, kind: "DELIVERY_CANCEL", quantity: o.quantity.toString(), value: o.value.toString(),
      date: o.date, label: `Annulation ${o.label}`, salesDocumentId: documentId, lotId: o.lotId,
    });
  }
}

/**
 * Validated goods receipt: each stocked product enters the chosen warehouse (tracked one by default) at its purchase
 * cost (line amounts HT after discount), which updates the weighted average cost; the product's purchase price becomes
 * this last cost. A product tracked by lot needs its lots, adding up to the received quantity (value split by quantity).
 */
export async function stockInForReceipt(tx: Tx, ctx: Ctx, documentId: string, opts: ReceiptStockOptions = {}) {
  const main = await trackedWarehouse(tx, ctx.tenantId);
  if (!main) return;
  const warehouseId = await activeWarehouse(tx, opts.warehouseId ?? main);
  const d = await tx.purchaseDocument.findUniqueOrThrow({ where: { id: documentId }, include: { lines: { include: { product: { select: { kind: true } } } } } });
  const byProduct = new Map<string, { qty: Decimal; value: Decimal }>();
  for (const l of d.lines) {
    if (!l.productId || l.product?.kind !== "STOCK") continue;
    const e = byProduct.get(l.productId) ?? { qty: new Decimal(0), value: new Decimal(0) };
    byProduct.set(l.productId, { qty: e.qty.plus(l.quantity.toString()), value: e.value.plus(l.lineHt.toString()) });
  }
  const products = await stockedProducts(tx, [...byProduct.keys()]);
  checkLotProducts(opts.lots, new Set([...products.values()].filter((p) => p.tracking !== "NONE").map((p) => p.id)));
  for (const [productId, { qty, value }] of [...byProduct.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const p = products.get(productId)!;
    const base = { productId, warehouseId, kind: "RECEIPT" as const, date: d.date, label: `BR ${d.number}`, purchaseDocumentId: d.id };
    if (p.tracking === "NONE") {
      await applyMove(tx, ctx, { ...base, quantity: qty, value });
    } else {
      const lots = (opts.lots ?? []).filter((l) => l.productId === productId);
      const sum = lots.reduce((a, l) => a.plus(l.quantity), new Decimal(0));
      if (!lots.length || !sum.equals(qty)) throw new ActionError("VALIDATION", "errors.lots_total_mismatch", { lots: ["errors.lots_total_mismatch"] });
      let valueLeft = value;
      for (const [i, l] of lots.entries()) {
        const lotId = await entryLot(tx, ctx, p, l, l.quantity);
        // The last lot takes what is left: the lots add up exactly to the line value.
        const v = i === lots.length - 1 ? valueLeft : value.times(l.quantity).dividedBy(qty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        valueLeft = valueLeft.minus(v);
        await applyMove(tx, ctx, { ...base, quantity: l.quantity, value: v, lotId });
      }
    }
    await tx.product.update({ where: { id: productId }, data: { purchasePriceHt: value.dividedBy(qty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2) } });
  }
}

/** Cancelled goods receipt: the received quantities leave again at the current average cost (refused if already sold). */
export async function stockBackForReceipt(tx: Tx, ctx: Ctx, documentId: string) {
  const ins = await tx.stockMove.findMany({ where: { purchaseDocumentId: documentId, kind: "RECEIPT" }, orderBy: [{ productId: "asc" }, { lotId: "asc" }] });
  for (const m of ins) {
    await applyMove(tx, ctx, {
      productId: m.productId, warehouseId: m.warehouseId, kind: "RECEIPT_CANCEL", quantity: m.quantity.toString(), date: m.date,
      label: `Annulation ${m.label}`, purchaseDocumentId: documentId, lotId: m.lotId,
    });
  }
}
