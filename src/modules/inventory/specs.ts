import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { optionalText } from "@/modules/settings/shared";
import type { StockMoveKind } from "@/generated/prisma/client";
import { activeWarehouse, applyMove, ENTRY_KINDS } from "./stock";
import { availableLots, entryLot, expiryDateSchema, lotNumberSchema } from "./lots";

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;
const quantity = z.string().transform((v) => v.replace(",", ".").trim()).pipe(z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, { message: "errors.quantity_format" }));
const positiveQuantity = quantity.refine((v) => Number(v) > 0, { message: "errors.quantity_positive" });
const unitCost = z.string().transform((v) => v.replace(",", ".").replace(/\s/g, "")).pipe(z.string().regex(/^\d{1,10}(\.\d{1,4})?$/, { message: "errors.amount_format" }));

async function stockWarehouse(tx: Tx, tenantId: string) {
  const s = await tx.tenantSettings.findUnique({ where: { tenantId }, select: { stockWarehouseId: true } });
  if (!s?.stockWarehouseId) throw new ActionError("CONFLICT", "errors.stock_not_configured");
  return s.stockWarehouseId;
}
const optUuid = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional());
/** Warehouse of a typed move: the chosen one (active), or the tracked one. */
async function moveWarehouse(tx: Tx, tenantId: string, chosen: string | undefined) {
  const main = await stockWarehouse(tx, tenantId);
  return chosen ? activeWarehouse(tx, chosen) : main;
}
async function stockedProduct(tx: Tx, productId: string) {
  const p = await tx.product.findUnique({ where: { id: productId }, select: { id: true, kind: true, active: true, reference: true, name: true, tracking: true } });
  if (!p) throw new ActionError("NOT_FOUND", "errors.notFound", { productId: ["errors.notFound"] });
  if (p.kind !== "STOCK") throw new ActionError("CONFLICT", "errors.product_not_stocked", { productId: ["errors.product_not_stocked"] });
  return p;
}

// ── Réglage : entrepôt suivi ──
export const getStockSettingsSpec: ActionSpec<Record<string, never>, { warehouseId: string | null; warehouses: { id: string; code: string; name: string }[] }> = {
  permission: "inventory.stock.view", module: "inventory", input: empty,
  handler: async ({ ctx, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { stockWarehouseId: true } });
    const warehouses = await tx.warehouse.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
    return { warehouseId: s?.stockWarehouseId ?? null, warehouses };
  },
};

/** Chooses the tracked warehouse. Once moves exist it cannot change (the stock would split across warehouses). */
export const setStockWarehouseSpec: ActionSpec<{ warehouseId: string }, { warehouseId: string }> = {
  permission: "inventory.stock.update", module: "inventory", input: z.object({ warehouseId: z.uuid({ message: "errors.required" }) }),
  handler: async ({ ctx, input, tx }) => {
    const w = await tx.warehouse.findUnique({ where: { id: input.warehouseId }, select: { id: true, active: true } });
    if (!w || !w.active) throw new ActionError("NOT_FOUND", "errors.notFound", { warehouseId: ["errors.notFound"] });
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { stockWarehouseId: true } });
    if (s?.stockWarehouseId && s.stockWarehouseId !== w.id && (await tx.stockMove.count()) > 0) throw new ActionError("CONFLICT", "errors.stock_warehouse_locked");
    await tx.tenantSettings.upsert({ where: { tenantId: ctx.tenantId }, update: { stockWarehouseId: w.id }, create: { tenantId: ctx.tenantId, stockWarehouseId: w.id } });
    await recordAudit(tx, ctx, { action: "inventory.warehouse_set", entity: "tenant_settings", before: s, after: { stockWarehouseId: w.id } });
    return { warehouseId: w.id };
  },
};

// ── Saisies ──
const entryInput = z.object({
  kind: z.enum(["OPENING", "RECEIPT", "RETURN_IN"], { message: "errors.required" }),
  productId: z.uuid({ message: "errors.required" }),
  quantity: positiveQuantity,
  unitCost: z.preprocess((v) => (v === "" || v === null ? undefined : v), unitCost.optional()),
  reference: optionalText(100),
  notes: optionalText(200),
  warehouseId: optUuid,
  lotNumber: z.preprocess((v) => (v === "" || v === null ? undefined : v), lotNumberSchema.optional()),
  expiryDate: expiryDateSchema,
}).superRefine((v, c) => {
  // A return comes back at the current average cost; an opening stock or a receipt brings its own cost.
  if (v.kind !== "RETURN_IN" && v.unitCost === undefined) c.addIssue({ code: "custom", path: ["unitCost"], message: "errors.required" });
});
type EntryInput = z.output<typeof entryInput>;
export const recordStockEntrySpec: ActionSpec<EntryInput, { id: string }> = {
  permission: "inventory.stock.create", module: "inventory", input: entryInput as unknown as z.ZodType<EntryInput>,
  handler: async ({ ctx, input, tx }) => {
    const warehouseId = await moveWarehouse(tx, ctx.tenantId, input.warehouseId);
    const p = await stockedProduct(tx, input.productId);
    const lotId = await entryLot(tx, ctx, p, { number: input.lotNumber, expiryDate: input.expiryDate }, input.quantity);
    const labels: Record<string, string> = { OPENING: "Stock initial", RECEIPT: "Entrée en stock", RETURN_IN: "Retour client" };
    const m = await applyMove(tx, ctx, {
      productId: p.id, warehouseId, kind: input.kind, quantity: input.quantity, unitCost: input.kind === "RETURN_IN" ? undefined : input.unitCost,
      date: casablancaToday(), label: input.notes ?? labels[input.kind], reference: input.reference ?? null, lotId,
    });
    await recordAudit(tx, ctx, { action: "inventory.entry", entity: "stock_move", entityId: m.id!, after: { kind: input.kind, product: p.reference, quantity: input.quantity, unitCost: input.unitCost } });
    return { id: m.id! };
  },
};

const adjustInput = z.object({
  productId: z.uuid({ message: "errors.required" }), countedQuantity: quantity, reason: z.string().trim().min(3, { message: "errors.reason_required" }).max(200),
  warehouseId: optUuid,
  /** Product tracked by lot: the lot counted (an existing one, or a new number found during the count). */
  lotId: optUuid,
  lotNumber: z.preprocess((v) => (v === "" || v === null ? undefined : v), lotNumberSchema.optional()),
  expiryDate: expiryDateSchema,
});
/**
 * Physical count: the difference with the book quantity goes in or out at the current average cost. For a product
 * tracked by lot the count is per lot (the product total moves by the same difference).
 */
export const adjustStockSpec: ActionSpec<z.output<typeof adjustInput>, { id: string }> = {
  permission: "inventory.stock.create", module: "inventory", input: adjustInput,
  handler: async ({ ctx, input, tx }) => {
    const warehouseId = await moveWarehouse(tx, ctx.tenantId, input.warehouseId);
    const p = await stockedProduct(tx, input.productId);
    let lotId: string | null = null;
    let book: Decimal;
    if (p.tracking === "NONE") {
      const lv = await tx.stockLevel.findUnique({ where: { tenantId_productId_warehouseId: { tenantId: ctx.tenantId, productId: p.id, warehouseId } } });
      book = new Decimal(lv?.quantity.toString() ?? 0);
    } else {
      if (input.lotId) {
        const lot = await tx.stockLot.findUnique({ where: { id: input.lotId }, select: { id: true, productId: true } });
        if (!lot || lot.productId !== p.id) throw new ActionError("VALIDATION", "errors.lot_unknown", { lotId: ["errors.lot_unknown"] });
        lotId = lot.id;
      } else {
        if (!input.lotNumber) throw new ActionError("VALIDATION", "errors.lot_required", { lotNumber: ["errors.lot_required"] });
        const existing = await tx.stockLot.findUnique({ where: { tenantId_productId_number: { tenantId: ctx.tenantId, productId: p.id, number: input.lotNumber } } });
        lotId = existing?.id ?? null;
      }
      const ll = lotId ? await tx.stockLotLevel.findUnique({ where: { tenantId_lotId_warehouseId: { tenantId: ctx.tenantId, lotId, warehouseId } } }) : null;
      book = new Decimal(ll?.quantity.toString() ?? 0);
      if (p.tracking === "SERIAL" && new Decimal(input.countedQuantity).gt(1)) throw new ActionError("VALIDATION", "errors.serial_quantity_one", { countedQuantity: ["errors.serial_quantity_one"] });
    }
    const diff = new Decimal(input.countedQuantity).minus(book);
    if (diff.isZero()) throw new ActionError("CONFLICT", "errors.stock_no_difference", { countedQuantity: ["errors.stock_no_difference"] });
    // A new lot found during the count is created with its number (and expiry date).
    if (p.tracking !== "NONE" && !lotId) lotId = await entryLot(tx, ctx, p, { number: input.lotNumber, expiryDate: input.expiryDate }, diff);
    const m = await applyMove(tx, ctx, {
      productId: p.id, warehouseId, kind: diff.gt(0) ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT", quantity: diff.abs(), date: casablancaToday(), label: `Inventaire : ${input.reason}`, lotId,
    });
    await recordAudit(tx, ctx, { action: "inventory.adjust", entity: "stock_move", entityId: m.id!, after: { product: p.reference, counted: input.countedQuantity, difference: diff.toFixed(3), lotId } });
    return { id: m.id! };
  },
};

// ── Consultation ──
export type StockRow = { productId: string; reference: string; name: string; unit: string; quantity: string; unitCost: string | null; value: string | null; minStock: string | null; belowMin: boolean };
const listStockInput = z.object({ warehouseId: optUuid, alerts: z.preprocess((v) => v === "1" || v === true, z.boolean()).optional() });

/** Quantity of each stocked product across all warehouses (the stock minimum compares to it). */
async function totalsByProduct(tx: Tx) {
  const sums = await tx.stockLevel.groupBy({ by: ["productId"], _sum: { quantity: true, value: true } });
  return new Map(sums.map((r) => [r.productId, { quantity: new Decimal(r._sum.quantity?.toString() ?? 0), value: new Decimal(r._sum.value?.toString() ?? 0) }]));
}

/**
 * Stock by product: one warehouse, or all warehouses added up (average cost = value / quantity). Costs and values only
 * for members allowed to see costs (catalog.costs.view). `alerts` keeps the products under their stock minimum
 * (compared to the total of all warehouses), including those with no stock at all.
 */
export const listStockSpec: ActionSpec<z.output<typeof listStockInput>, StockRow[]> = {
  permission: "inventory.stock.view", module: "inventory", input: listStockInput as unknown as z.ZodType<z.output<typeof listStockInput>>,
  handler: async ({ ctx, input, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { stockWarehouseId: true } });
    if (!s?.stockWarehouseId) return [];
    const costs = ctx.permissions.has("catalog.costs.view");
    const totals = await totalsByProduct(tx);
    let rows: { productId: string; quantity: Decimal; value: Decimal }[];
    if (input.warehouseId) {
      const levels = await tx.stockLevel.findMany({ where: { warehouseId: input.warehouseId } });
      rows = levels.map((l) => ({ productId: l.productId, quantity: new Decimal(l.quantity.toString()), value: new Decimal(l.value.toString()) }));
    } else {
      rows = [...totals.entries()].map(([productId, t]) => ({ productId, ...t }));
    }
    const withMin = await tx.product.findMany({ where: { kind: "STOCK", minStock: { not: null } }, select: { id: true } });
    const ids = new Set([...rows.map((r) => r.productId), ...withMin.map((p) => p.id)]);
    const products = await tx.product.findMany({ where: { id: { in: [...ids] } }, select: { id: true, reference: true, name: true, unit: true, minStock: true } });
    const byRow = new Map(rows.map((r) => [r.productId, r]));
    const out = products.map((p) => {
      const r = byRow.get(p.id);
      const total = totals.get(p.id)?.quantity ?? new Decimal(0);
      const belowMin = p.minStock !== null && total.lt(p.minStock.toString());
      const q = r?.quantity ?? new Decimal(0);
      const v = r?.value ?? new Decimal(0);
      return {
        productId: p.id, reference: p.reference, name: p.name, unit: p.unit, quantity: q.toFixed(3),
        unitCost: costs ? (q.gt(0) ? v.dividedBy(q) : new Decimal(0)).toFixed(4) : null, value: costs ? v.toFixed(2) : null,
        minStock: p.minStock?.toFixed(3) ?? null, belowMin, listed: Boolean(r),
      };
    });
    return out
      .filter((r) => (input.alerts ? r.belowMin : r.listed))
      .sort((a, b) => a.reference.localeCompare(b.reference))
      .map((r) => { const { listed, ...row } = r; void listed; return row; });
  },
};

export type WarehouseValue = { warehouseId: string; code: string; name: string; main: boolean; products: number; value: string | null };
/** Stock value of each warehouse (values only for members allowed to see costs) and the number of products under their minimum. */
export const getStockOverviewSpec: ActionSpec<Record<string, never>, { warehouses: WarehouseValue[]; belowMin: number }> = {
  permission: "inventory.stock.view", module: "inventory", input: empty,
  handler: async ({ ctx, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { stockWarehouseId: true } });
    const costs = ctx.permissions.has("catalog.costs.view");
    const sums = await tx.stockLevel.groupBy({ by: ["warehouseId"], where: { quantity: { gt: 0 } }, _sum: { value: true }, _count: { productId: true } });
    const byW = new Map(sums.map((r) => [r.warehouseId, r]));
    const warehouses = await tx.warehouse.findMany({ where: { OR: [{ active: true }, { id: { in: [...byW.keys()] } }] }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
    const totals = await totalsByProduct(tx);
    const mins = await tx.product.findMany({ where: { kind: "STOCK", minStock: { not: null } }, select: { id: true, minStock: true } });
    const belowMin = mins.filter((p) => (totals.get(p.id)?.quantity ?? new Decimal(0)).lt(p.minStock!.toString())).length;
    return {
      belowMin,
      warehouses: warehouses.map((w) => ({
        warehouseId: w.id, code: w.code, name: w.name, main: w.id === s?.stockWarehouseId, products: byW.get(w.id)?._count.productId ?? 0,
        value: costs ? new Decimal(byW.get(w.id)?._sum.value?.toString() ?? 0).toFixed(2) : null,
      })),
    };
  },
};

export type LotRow = { lotId: string; productId: string; reference: string; name: string; number: string; expiryDate: Date | null; quantity: string; byWarehouse: { code: string; quantity: string }[]; status: "expired" | "soon" | "ok" | "none" };
const lotsInput = z.object({ productId: optUuid, q: optionalText(60), stock: z.preprocess((v) => v !== "all", z.boolean()).optional() });
/** Lots and serial numbers: quantity per warehouse, expired or expiring within 30 days (Casablanca date). */
export const listLotsSpec: ActionSpec<z.output<typeof lotsInput>, LotRow[]> = {
  permission: "inventory.stock.view", module: "inventory", input: lotsInput as unknown as z.ZodType<z.output<typeof lotsInput>>,
  handler: async ({ input, tx }) => {
    const lots = await tx.stockLot.findMany({
      where: { ...(input.productId ? { productId: input.productId } : {}), ...(input.q ? { number: { contains: input.q, mode: "insensitive" as const } } : {}) },
      orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], take: 2000,
    });
    const levels = await tx.stockLotLevel.findMany({ where: { lotId: { in: lots.map((l) => l.id) }, quantity: { gt: 0 } } });
    const warehouses = new Map((await tx.warehouse.findMany({ select: { id: true, code: true } })).map((w) => [w.id, w.code]));
    const products = new Map((await tx.product.findMany({ where: { id: { in: [...new Set(lots.map((l) => l.productId))] } }, select: { id: true, reference: true, name: true } })).map((p) => [p.id, p]));
    const today = casablancaToday();
    const soon = new Date(today.getTime() + 30 * 86_400_000);
    return lots.map((l) => {
      const mine = levels.filter((lv) => lv.lotId === l.id);
      const quantity = mine.reduce((a, lv) => a.plus(lv.quantity.toString()), new Decimal(0));
      const status: LotRow["status"] = !l.expiryDate ? "none" : l.expiryDate < today ? "expired" : l.expiryDate <= soon ? "soon" : "ok";
      return {
        lotId: l.id, productId: l.productId, reference: products.get(l.productId)?.reference ?? "", name: products.get(l.productId)?.name ?? "", number: l.number,
        expiryDate: l.expiryDate, quantity: quantity.toFixed(3), byWarehouse: mine.map((lv) => ({ code: warehouses.get(lv.warehouseId) ?? "", quantity: lv.quantity.toFixed(3) })).sort((a, b) => a.code.localeCompare(b.code)), status,
      };
    }).filter((r) => (input.stock === false ? true : Number(r.quantity) > 0));
  },
};

/** Lots in stock of the given products, per warehouse, in FEFO order (delivery, transfer and count forms). */
export const listLotChoicesSpec: ActionSpec<{ productIds: string[] }, { productId: string; warehouseId: string; lotId: string; number: string; expiryDate: string | null; quantity: string }[]> = {
  permission: "inventory.stock.view", module: "inventory", input: z.object({ productIds: z.array(z.uuid()).max(500) }),
  handler: async ({ input, tx }) => {
    const warehouses = await tx.warehouse.findMany({ where: { active: true }, select: { id: true } });
    const out: { productId: string; warehouseId: string; lotId: string; number: string; expiryDate: string | null; quantity: string }[] = [];
    for (const productId of input.productIds) {
      for (const w of warehouses) {
        for (const l of await availableLots(tx, productId, w.id)) out.push({ productId, warehouseId: w.id, lotId: l.lotId, number: l.number, expiryDate: l.expiryDate?.toISOString().slice(0, 10) ?? null, quantity: l.quantity.toFixed(3) });
      }
    }
    return out;
  },
};

export const MOVES_PAGE_SIZE = 50;
const movesInput = z.object({ productId: optUuid, lotId: optUuid, warehouseId: optUuid, page: z.coerce.number().int().min(1).default(1) });
export type MoveRow = { id: string; date: Date; createdAt: Date; kind: StockMoveKind; entry: boolean; reference: string; name: string; quantity: string; unitCost: string | null; value: string | null; quantityAfter: string; label: string; moveReference: string | null; salesDocumentId: string | null; purchaseDocumentId: string | null; transferId: string | null; posTicketId: string | null; warehouse: string; lot: string | null };
export const listMovesSpec: ActionSpec<z.infer<typeof movesInput>, { total: number; pageSize: number; rows: MoveRow[] }> = {
  permission: "inventory.stock.view", module: "inventory", input: movesInput,
  handler: async ({ ctx, input, tx }) => {
    const costs = ctx.permissions.has("catalog.costs.view");
    const where = { ...(input.productId ? { productId: input.productId } : {}), ...(input.lotId ? { lotId: input.lotId } : {}), ...(input.warehouseId ? { warehouseId: input.warehouseId } : {}) };
    const total = await tx.stockMove.count({ where });
    const moves = await tx.stockMove.findMany({ where, orderBy: { createdAt: "desc" }, skip: (input.page - 1) * MOVES_PAGE_SIZE, take: MOVES_PAGE_SIZE });
    const products = await tx.product.findMany({ where: { id: { in: [...new Set(moves.map((m) => m.productId))] } }, select: { id: true, reference: true, name: true } });
    const byId = new Map(products.map((p) => [p.id, p]));
    const warehouses = new Map((await tx.warehouse.findMany({ select: { id: true, code: true } })).map((w) => [w.id, w.code]));
    const lotIds = [...new Set(moves.map((m) => m.lotId).filter((x): x is string => Boolean(x)))];
    const lots = new Map((await tx.stockLot.findMany({ where: { id: { in: lotIds } }, select: { id: true, number: true } })).map((l) => [l.id, l.number]));
    return {
      total, pageSize: MOVES_PAGE_SIZE,
      rows: moves.map((m) => ({
        id: m.id, date: m.date, createdAt: m.createdAt, kind: m.kind, entry: ENTRY_KINDS.includes(m.kind), reference: byId.get(m.productId)?.reference ?? "", name: byId.get(m.productId)?.name ?? "",
        quantity: m.quantity.toFixed(3), unitCost: costs ? m.unitCost.toFixed(4) : null, value: costs ? m.value.toFixed(2) : null,
        quantityAfter: m.quantityAfter.toFixed(3), label: m.label, moveReference: m.reference, salesDocumentId: m.salesDocumentId, purchaseDocumentId: m.purchaseDocumentId,
        transferId: m.transferId, posTicketId: m.posTicketId, warehouse: warehouses.get(m.warehouseId) ?? "", lot: m.lotId ? lots.get(m.lotId) ?? null : null,
      })),
    };
  },
};

/** Stocked products for the entry forms. */
export type StockProduct = { id: string; reference: string; name: string; tracking: "NONE" | "LOT" | "SERIAL" };
export const stockProductsSpec: ActionSpec<Record<string, never>, StockProduct[]> = {
  permission: "inventory.stock.create", module: "inventory", input: empty,
  handler: async ({ tx }) => tx.product.findMany({ where: { kind: "STOCK", active: true }, orderBy: { reference: "asc" }, select: { id: true, reference: true, name: true, tracking: true } }),
};

// ── Validation des bons de livraison et de réception (vague C) ──
export type StockValidation = {
  mainId: string; warehouses: { id: string; code: string; name: string }[];
  products: { id: string; reference: string; name: string; tracking: "NONE" | "LOT" | "SERIAL"; quantity: string }[];
  lots: { productId: string; warehouseId: string; lotId: string; number: string; expiryDate: string | null; quantity: string }[];
};
const validationInput = z.object({ lines: z.array(z.object({ productId: z.uuid(), quantity: z.string() })).max(500) });
/**
 * What the validation dialog needs: the warehouses (tracked one first), the stocked products of the document with their
 * total quantity, and the lots in stock of the tracked ones. Null while the stock is not tracked.
 */
export const getStockValidationSpec: ActionSpec<z.output<typeof validationInput>, StockValidation | null> = {
  permission: "inventory.stock.view", module: "inventory", input: validationInput,
  handler: async ({ ctx, input, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { stockWarehouseId: true } });
    if (!s?.stockWarehouseId) return null;
    const warehouses = (await tx.warehouse.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }))
      .sort((a, b) => Number(b.id === s.stockWarehouseId) - Number(a.id === s.stockWarehouseId));
    const rows = await tx.product.findMany({ where: { id: { in: [...new Set(input.lines.map((l) => l.productId))] }, kind: "STOCK" }, select: { id: true, reference: true, name: true, tracking: true } });
    const products = rows.map((p) => ({ ...p, quantity: input.lines.filter((l) => l.productId === p.id).reduce((a, l) => a.plus(l.quantity), new Decimal(0)).toFixed(3) }))
      .sort((a, b) => a.reference.localeCompare(b.reference));
    const lots: StockValidation["lots"] = [];
    for (const p of products.filter((x) => x.tracking !== "NONE")) {
      for (const w of warehouses) {
        for (const l of await availableLots(tx, p.id, w.id)) lots.push({ productId: p.id, warehouseId: w.id, lotId: l.lotId, number: l.number, expiryDate: l.expiryDate?.toISOString().slice(0, 10) ?? null, quantity: l.quantity.toFixed(3) });
      }
    }
    return { mainId: s.stockWarehouseId, warehouses, products, lots };
  },
};

export type DocumentStockRow = { reference: string; name: string; warehouse: string; lot: string | null; expiryDate: Date | null; quantity: string; kind: StockMoveKind };
const documentStockInput = z.object({ salesDocumentId: optUuid, purchaseDocumentId: optUuid });
/** Stock moves of a delivery note or a goods receipt: warehouse and lots actually delivered or received. */
export const listDocumentStockSpec: ActionSpec<z.output<typeof documentStockInput>, DocumentStockRow[]> = {
  permission: "inventory.stock.view", module: "inventory", input: documentStockInput as unknown as z.ZodType<z.output<typeof documentStockInput>>,
  handler: async ({ input, tx }) => {
    if (!input.salesDocumentId && !input.purchaseDocumentId) return [];
    const moves = await tx.stockMove.findMany({ where: input.salesDocumentId ? { salesDocumentId: input.salesDocumentId } : { purchaseDocumentId: input.purchaseDocumentId }, orderBy: { createdAt: "asc" } });
    const products = new Map((await tx.product.findMany({ where: { id: { in: [...new Set(moves.map((m) => m.productId))] } }, select: { id: true, reference: true, name: true } })).map((p) => [p.id, p]));
    const warehouses = new Map((await tx.warehouse.findMany({ select: { id: true, code: true } })).map((w) => [w.id, w.code]));
    const lots = new Map((await tx.stockLot.findMany({ where: { id: { in: moves.map((m) => m.lotId).filter((x): x is string => Boolean(x)) } } })).map((l) => [l.id, l]));
    return moves.map((m) => ({
      reference: products.get(m.productId)?.reference ?? "", name: products.get(m.productId)?.name ?? "", warehouse: warehouses.get(m.warehouseId) ?? "",
      lot: m.lotId ? lots.get(m.lotId)?.number ?? null : null, expiryDate: m.lotId ? lots.get(m.lotId)?.expiryDate ?? null : null, quantity: m.quantity.toFixed(3), kind: m.kind,
    }));
  },
};
