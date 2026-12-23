import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { optionalText } from "@/modules/settings/shared";
import type { StockMoveKind } from "@/generated/prisma/client";
import { applyMove, ENTRY_KINDS } from "./stock";

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;
const quantity = z.string().transform((v) => v.replace(",", ".").trim()).pipe(z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, { message: "errors.quantity_format" }));
const positiveQuantity = quantity.refine((v) => Number(v) > 0, { message: "errors.quantity_positive" });
const unitCost = z.string().transform((v) => v.replace(",", ".").replace(/\s/g, "")).pipe(z.string().regex(/^\d{1,10}(\.\d{1,4})?$/, { message: "errors.amount_format" }));

async function stockWarehouse(tx: Tx, tenantId: string) {
  const s = await tx.tenantSettings.findUnique({ where: { tenantId }, select: { stockWarehouseId: true } });
  if (!s?.stockWarehouseId) throw new ActionError("CONFLICT", "errors.stock_not_configured");
  return s.stockWarehouseId;
}
async function stockedProduct(tx: Tx, productId: string) {
  const p = await tx.product.findUnique({ where: { id: productId }, select: { id: true, kind: true, active: true, reference: true, name: true } });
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
}).superRefine((v, c) => {
  // A return comes back at the current average cost; an opening stock or a receipt brings its own cost.
  if (v.kind !== "RETURN_IN" && v.unitCost === undefined) c.addIssue({ code: "custom", path: ["unitCost"], message: "errors.required" });
});
type EntryInput = z.output<typeof entryInput>;
export const recordStockEntrySpec: ActionSpec<EntryInput, { id: string }> = {
  permission: "inventory.stock.create", module: "inventory", input: entryInput as unknown as z.ZodType<EntryInput>,
  handler: async ({ ctx, input, tx }) => {
    const warehouseId = await stockWarehouse(tx, ctx.tenantId);
    const p = await stockedProduct(tx, input.productId);
    const labels: Record<string, string> = { OPENING: "Stock initial", RECEIPT: "Entrée en stock", RETURN_IN: "Retour client" };
    const m = await applyMove(tx, ctx, {
      productId: p.id, warehouseId, kind: input.kind, quantity: input.quantity, unitCost: input.kind === "RETURN_IN" ? undefined : input.unitCost,
      date: casablancaToday(), label: input.notes ?? labels[input.kind], reference: input.reference ?? null,
    });
    await recordAudit(tx, ctx, { action: "inventory.entry", entity: "stock_move", entityId: m.id!, after: { kind: input.kind, product: p.reference, quantity: input.quantity, unitCost: input.unitCost } });
    return { id: m.id! };
  },
};

const adjustInput = z.object({ productId: z.uuid({ message: "errors.required" }), countedQuantity: quantity, reason: z.string().trim().min(3, { message: "errors.reason_required" }).max(200) });
/** Physical count: the difference with the book quantity goes in or out at the current average cost. */
export const adjustStockSpec: ActionSpec<z.output<typeof adjustInput>, { id: string }> = {
  permission: "inventory.stock.create", module: "inventory", input: adjustInput,
  handler: async ({ ctx, input, tx }) => {
    const warehouseId = await stockWarehouse(tx, ctx.tenantId);
    const p = await stockedProduct(tx, input.productId);
    const lv = await tx.stockLevel.findUnique({ where: { tenantId_productId_warehouseId: { tenantId: ctx.tenantId, productId: p.id, warehouseId } } });
    const diff = new Decimal(input.countedQuantity).minus(lv?.quantity.toString() ?? 0);
    if (diff.isZero()) throw new ActionError("CONFLICT", "errors.stock_no_difference", { countedQuantity: ["errors.stock_no_difference"] });
    const m = await applyMove(tx, ctx, {
      productId: p.id, warehouseId, kind: diff.gt(0) ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT", quantity: diff.abs(), date: casablancaToday(), label: `Inventaire : ${input.reason}`,
    });
    await recordAudit(tx, ctx, { action: "inventory.adjust", entity: "stock_move", entityId: m.id!, after: { product: p.reference, counted: input.countedQuantity, difference: diff.toFixed(3) } });
    return { id: m.id! };
  },
};

// ── Consultation ──
export type StockRow = { productId: string; reference: string; name: string; unit: string; quantity: string; unitCost: string | null; value: string | null };
/** Stock of the tracked warehouse; costs and values only for members allowed to see costs (catalog.costs.view). */
export const listStockSpec: ActionSpec<Record<string, never>, StockRow[]> = {
  permission: "inventory.stock.view", module: "inventory", input: empty,
  handler: async ({ ctx, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { stockWarehouseId: true } });
    if (!s?.stockWarehouseId) return [];
    const costs = ctx.permissions.has("catalog.costs.view");
    const levels = await tx.stockLevel.findMany({ where: { warehouseId: s.stockWarehouseId } });
    const products = await tx.product.findMany({ where: { id: { in: levels.map((l) => l.productId) } }, select: { id: true, reference: true, name: true, unit: true } });
    const byId = new Map(products.map((p) => [p.id, p]));
    return levels
      .map((l) => ({ l, p: byId.get(l.productId)! }))
      .sort((a, b) => a.p.reference.localeCompare(b.p.reference))
      .map(({ l, p }) => ({
        productId: p.id, reference: p.reference, name: p.name, unit: p.unit, quantity: l.quantity.toFixed(3),
        unitCost: costs ? l.unitCost.toFixed(4) : null, value: costs ? l.value.toFixed(2) : null,
      }));
  },
};

export const MOVES_PAGE_SIZE = 50;
const movesInput = z.object({ productId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()), page: z.coerce.number().int().min(1).default(1) });
export type MoveRow = { id: string; date: Date; createdAt: Date; kind: StockMoveKind; entry: boolean; reference: string; name: string; quantity: string; unitCost: string | null; value: string | null; quantityAfter: string; label: string; moveReference: string | null; salesDocumentId: string | null; purchaseDocumentId: string | null };
export const listMovesSpec: ActionSpec<z.infer<typeof movesInput>, { total: number; pageSize: number; rows: MoveRow[] }> = {
  permission: "inventory.stock.view", module: "inventory", input: movesInput,
  handler: async ({ ctx, input, tx }) => {
    const costs = ctx.permissions.has("catalog.costs.view");
    const where = input.productId ? { productId: input.productId } : {};
    const total = await tx.stockMove.count({ where });
    const moves = await tx.stockMove.findMany({ where, orderBy: { createdAt: "desc" }, skip: (input.page - 1) * MOVES_PAGE_SIZE, take: MOVES_PAGE_SIZE });
    const products = await tx.product.findMany({ where: { id: { in: [...new Set(moves.map((m) => m.productId))] } }, select: { id: true, reference: true, name: true } });
    const byId = new Map(products.map((p) => [p.id, p]));
    return {
      total, pageSize: MOVES_PAGE_SIZE,
      rows: moves.map((m) => ({
        id: m.id, date: m.date, createdAt: m.createdAt, kind: m.kind, entry: ENTRY_KINDS.includes(m.kind), reference: byId.get(m.productId)?.reference ?? "", name: byId.get(m.productId)?.name ?? "",
        quantity: m.quantity.toFixed(3), unitCost: costs ? m.unitCost.toFixed(4) : null, value: costs ? m.value.toFixed(2) : null,
        quantityAfter: m.quantityAfter.toFixed(3), label: m.label, moveReference: m.reference, salesDocumentId: m.salesDocumentId, purchaseDocumentId: m.purchaseDocumentId,
      })),
    };
  },
};

/** Stocked products for the entry forms. */
export const stockProductsSpec: ActionSpec<Record<string, never>, { id: string; reference: string; name: string }[]> = {
  permission: "inventory.stock.create", module: "inventory", input: empty,
  handler: async ({ tx }) => tx.product.findMany({ where: { kind: "STOCK", active: true }, orderBy: { reference: "asc" }, select: { id: true, reference: true, name: true } }),
};
