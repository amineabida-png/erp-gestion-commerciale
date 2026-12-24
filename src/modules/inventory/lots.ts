import Decimal from "decimal.js";
import { z } from "zod";
import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";
import type { ProductTracking } from "@/generated/prisma/client";

// Lots and serial numbers (wave C). A serial number is a lot of quantity 1. Exits follow FEFO when no lot is chosen:
// the lot that expires first leaves first, lots without an expiry date last, then the oldest lot.

type Ctx = { tenantId: string };
export type TrackedProduct = { id: string; reference: string; tracking: ProductTracking };
export type EntryLot = { productId: string; number: string; expiryDate?: string; quantity: string };
export type ExitLot = { productId: string; lotId: string; quantity: string };
export type AvailableLot = { lotId: string; number: string; expiryDate: Date | null; createdAt: Date; quantity: Decimal };

const qty = z.string().transform((v) => v.replace(",", ".").trim()).pipe(z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, { message: "errors.quantity_format" }))
  .refine((v) => Number(v) > 0, { message: "errors.quantity_positive" });
export const lotNumberSchema = z.string().trim().min(1, { message: "errors.required" }).max(60);
export const expiryDateSchema = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.date_format" }).optional());
export const entryLotSchema = z.object({ productId: z.uuid(), number: lotNumberSchema, expiryDate: expiryDateSchema, quantity: qty });
export const exitLotSchema = z.object({ productId: z.uuid(), lotId: z.uuid(), quantity: qty });

/** Lot lists arrive from the forms as JSON text; an empty value means "none given". */
export const jsonList = <T extends z.ZodType>(item: T) =>
  z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return undefined;
    if (typeof v !== "string") return v;
    try { return JSON.parse(v); } catch { return v; }
  }, z.array(item).max(2000).optional());

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Lot of an entry: found or created by its number. Null for a product without tracking. A serial number enters one
 * unit at a time and only when it is not already in stock; an existing lot keeps its expiry date.
 */
export async function entryLot(tx: Tx, ctx: Ctx, p: TrackedProduct, lot: { number?: string; expiryDate?: string } | undefined, quantity: Decimal.Value): Promise<string | null> {
  if (p.tracking === "NONE") return null;
  const number = lot?.number?.trim();
  if (!number) throw new ActionError("VALIDATION", "errors.lot_required", { lotNumber: ["errors.lot_required"] });
  if (p.tracking === "SERIAL" && !new Decimal(quantity).equals(1)) throw new ActionError("VALIDATION", "errors.serial_quantity_one", { quantity: ["errors.serial_quantity_one"] });
  const existing = await tx.stockLot.findUnique({ where: { tenantId_productId_number: { tenantId: ctx.tenantId, productId: p.id, number } } });
  if (existing) {
    if (lot?.expiryDate && ymd(existing.expiryDate) !== lot.expiryDate) throw new ActionError("CONFLICT", "errors.lot_expiry_mismatch", { expiryDate: ["errors.lot_expiry_mismatch"] });
    if (p.tracking === "SERIAL") {
      const inStock = await tx.stockLotLevel.aggregate({ where: { lotId: existing.id }, _sum: { quantity: true } });
      if (new Decimal(inStock._sum.quantity?.toString() ?? 0).gt(0)) throw new ActionError("CONFLICT", "errors.serial_in_stock", { lotNumber: ["errors.serial_in_stock"] });
    }
    return existing.id;
  }
  const created = await tx.stockLot.create({
    data: { tenantId: ctx.tenantId, productId: p.id, number, expiryDate: lot?.expiryDate ? new Date(`${lot.expiryDate}T00:00:00Z`) : null },
    select: { id: true },
  });
  return created.id;
}

/** Lots of a product with stock in a warehouse, in FEFO order. */
export async function availableLots(tx: Tx, productId: string, warehouseId: string): Promise<AvailableLot[]> {
  const lots = await tx.stockLot.findMany({ where: { productId }, select: { id: true, number: true, expiryDate: true, createdAt: true } });
  if (!lots.length) return [];
  const levels = await tx.stockLotLevel.findMany({ where: { warehouseId, lotId: { in: lots.map((l) => l.id) }, quantity: { gt: 0 } } });
  const byId = new Map(lots.map((l) => [l.id, l]));
  return levels
    .map((lv) => { const l = byId.get(lv.lotId)!; return { lotId: l.id, number: l.number, expiryDate: l.expiryDate, createdAt: l.createdAt, quantity: new Decimal(lv.quantity.toString()) }; })
    .sort(fefoOrder);
}

export function fefoOrder(a: { expiryDate: Date | null; createdAt: Date; number: string }, b: { expiryDate: Date | null; createdAt: Date; number: string }) {
  if (a.expiryDate && b.expiryDate && a.expiryDate.getTime() !== b.expiryDate.getTime()) return a.expiryDate.getTime() - b.expiryDate.getTime();
  if (a.expiryDate && !b.expiryDate) return -1;
  if (!a.expiryDate && b.expiryDate) return 1;
  if (a.createdAt.getTime() !== b.createdAt.getTime()) return a.createdAt.getTime() - b.createdAt.getTime();
  return a.number.localeCompare(b.number);
}

/** FEFO split of a quantity over the available lots; what cannot be covered is returned as the shortage. */
export function fefoSplit(lots: AvailableLot[], quantity: Decimal.Value): { allocations: { lotId: string; quantity: Decimal }[]; shortage: Decimal } {
  let left = new Decimal(quantity);
  const allocations: { lotId: string; quantity: Decimal }[] = [];
  for (const l of lots) {
    if (left.lte(0)) break;
    const take = Decimal.min(left, l.quantity);
    allocations.push({ lotId: l.lotId, quantity: take });
    left = left.minus(take);
  }
  return { allocations, shortage: Decimal.max(left, 0) };
}

/**
 * Lots leaving for one product: the chosen ones (they must belong to the product and add up to the quantity), or the
 * FEFO split, refused when the lots in the warehouse do not cover the quantity.
 */
export async function exitAllocations(tx: Tx, p: TrackedProduct, warehouseId: string, quantity: Decimal.Value, chosen: ExitLot[] | undefined) {
  const total = new Decimal(quantity);
  if (p.tracking === "SERIAL" && !total.isInteger()) throw new ActionError("VALIDATION", "errors.serial_quantity_integer");
  const mine = (chosen ?? []).filter((c) => c.productId === p.id && Number(c.quantity) > 0);
  if (!mine.length) {
    const { allocations, shortage } = fefoSplit(await availableLots(tx, p.id, warehouseId), total);
    if (shortage.gt(0)) throw new ActionError("CONFLICT", "errors.lot_stock_insufficient", { lots: ["errors.lot_stock_insufficient"] });
    return allocations;
  }
  const lots = await tx.stockLot.findMany({ where: { id: { in: mine.map((c) => c.lotId) } }, select: { id: true, productId: true } });
  if (lots.length !== new Set(mine.map((c) => c.lotId)).size || lots.some((l) => l.productId !== p.id)) throw new ActionError("VALIDATION", "errors.lot_unknown", { lots: ["errors.lot_unknown"] });
  const sum = mine.reduce((a, c) => a.plus(c.quantity), new Decimal(0));
  if (!sum.equals(total)) throw new ActionError("VALIDATION", "errors.lots_total_mismatch", { lots: ["errors.lots_total_mismatch"] });
  const merged = new Map<string, Decimal>();
  for (const c of mine) merged.set(c.lotId, (merged.get(c.lotId) ?? new Decimal(0)).plus(c.quantity));
  return [...merged.entries()].map(([lotId, q]) => ({ lotId, quantity: q }));
}

/** Lots given for products the document does not carry, or that are not tracked, are refused. */
export function checkLotProducts(given: { productId: string }[] | undefined, tracked: Set<string>) {
  if (given?.some((g) => !tracked.has(g.productId))) throw new ActionError("VALIDATION", "errors.lot_unknown", { lots: ["errors.lot_unknown"] });
}
