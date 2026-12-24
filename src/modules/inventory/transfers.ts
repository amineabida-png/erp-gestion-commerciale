import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { nextNumber, SequenceNotFoundError } from "@/platform/sequences/sequences";
import { idSchema, optionalText } from "@/modules/settings/shared";
import type { StockTransferStatus } from "@/generated/prisma/client";
import { activeWarehouse, applyMove, trackedWarehouse } from "./stock";
import { exitAllocations, jsonList } from "./lots";

// Transfers between two warehouses (wave C): DRAFT → SHIPPED (the goods leave the departure warehouse at its average
// cost) → RECEIVED (they enter the arrival warehouse with the value they left with). A shipped transfer not yet received
// can be cancelled: the goods come back to the departure warehouse with the same value. No accounting entry: both
// warehouses belong to the same stock account (3111).

const qty = z.string().transform((v) => v.replace(",", ".").trim()).pipe(z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, { message: "errors.quantity_format" }))
  .refine((v) => Number(v) > 0, { message: "errors.quantity_positive" });
const lineSchema = z.object({ productId: z.uuid(), lotId: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional()), quantity: qty });
const transferInput = z.object({
  id: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional()),
  fromWarehouseId: z.uuid({ message: "errors.required" }),
  toWarehouseId: z.uuid({ message: "errors.required" }),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.date_format" }),
  notes: optionalText(300),
  lines: jsonList(lineSchema),
}).superRefine((v, c) => {
  if (v.fromWarehouseId === v.toWarehouseId) c.addIssue({ code: "custom", path: ["toWarehouseId"], message: "errors.transfer_same_warehouse" });
  if (!v.lines?.length) c.addIssue({ code: "custom", path: ["lines"], message: "errors.empty_document" });
});
type TransferInput = z.output<typeof transferInput>;

async function requireTracking(tx: Tx, tenantId: string) {
  if (!(await trackedWarehouse(tx, tenantId))) throw new ActionError("CONFLICT", "errors.stock_not_configured");
}

async function lockTransfer(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM stock_transfer WHERE id = ${id}::uuid FOR UPDATE`;
  const t = await tx.stockTransfer.findUnique({ where: { id }, include: { lines: { orderBy: { position: "asc" } } } });
  if (!t) throw new ActionError("NOT_FOUND", "errors.notFound");
  return t;
}

/** Lines: stocked products, lots of the right product, whole quantities for serial numbers. */
async function checkLines(tx: Tx, lines: z.output<typeof lineSchema>[]) {
  const products = await tx.product.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.productId))] } }, select: { id: true, kind: true, tracking: true } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const lotIds = lines.map((l) => l.lotId).filter((x): x is string => Boolean(x));
  const lots = new Map((await tx.stockLot.findMany({ where: { id: { in: lotIds } }, select: { id: true, productId: true } })).map((l) => [l.id, l]));
  for (const l of lines) {
    const p = byId.get(l.productId);
    if (!p || p.kind !== "STOCK") throw new ActionError("VALIDATION", "errors.product_not_stocked", { lines: ["errors.product_not_stocked"] });
    if (l.lotId && (p.tracking === "NONE" || lots.get(l.lotId)?.productId !== p.id)) throw new ActionError("VALIDATION", "errors.lot_unknown", { lines: ["errors.lot_unknown"] });
    if (p.tracking === "SERIAL" && !new Decimal(l.quantity).isInteger()) throw new ActionError("VALIDATION", "errors.serial_quantity_integer", { lines: ["errors.serial_quantity_integer"] });
  }
}

/** Creates or updates a draft transfer (its lines are replaced). */
export const saveTransferSpec: ActionSpec<TransferInput, { id: string }> = {
  permission: "inventory.transfers.create", module: "inventory", input: transferInput as unknown as z.ZodType<TransferInput>,
  handler: async ({ ctx, input, tx }) => {
    await requireTracking(tx, ctx.tenantId);
    await activeWarehouse(tx, input.fromWarehouseId);
    try { await activeWarehouse(tx, input.toWarehouseId); } catch { throw new ActionError("NOT_FOUND", "errors.notFound", { toWarehouseId: ["errors.notFound"] }); }
    await checkLines(tx, input.lines!);
    const data = { fromWarehouseId: input.fromWarehouseId, toWarehouseId: input.toWarehouseId, date: new Date(`${input.date}T00:00:00Z`), notes: input.notes ?? null };
    let id: string;
    if (input.id) {
      const t = await lockTransfer(tx, input.id);
      if (t.status !== "DRAFT") throw new ActionError("CONFLICT", "errors.already_validated");
      await tx.stockTransfer.update({ where: { id: t.id }, data });
      await tx.stockTransferLine.deleteMany({ where: { transferId: t.id } });
      id = t.id;
    } else {
      id = (await tx.stockTransfer.create({ data: { tenantId: ctx.tenantId, ...data, createdById: ctx.membershipId || null }, select: { id: true } })).id;
    }
    await tx.stockTransferLine.createMany({
      data: input.lines!.map((l, i) => ({ tenantId: ctx.tenantId, transferId: id, position: i + 1, productId: l.productId, lotId: l.lotId ?? null, quantity: new Decimal(l.quantity).toFixed(3) })),
    });
    await recordAudit(tx, ctx, { action: input.id ? "inventory.transfer_updated" : "inventory.transfer_created", entity: "stock_transfer", entityId: id, after: { ...data, lines: input.lines } });
    return { id };
  },
};

export const deleteTransferDraftSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "inventory.transfers.create", module: "inventory", input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const t = await lockTransfer(tx, input.id);
    if (t.status !== "DRAFT") throw new ActionError("CONFLICT", "errors.already_validated");
    await tx.stockTransfer.delete({ where: { id: t.id } });
    await recordAudit(tx, ctx, { action: "inventory.transfer_deleted", entity: "stock_transfer", entityId: t.id });
    return { id: t.id };
  },
};

/** Ships a draft: number TR-, the goods leave the departure warehouse (lots chosen on the line, or FEFO). */
export const shipTransferSpec: ActionSpec<z.infer<typeof idSchema>, { number: string }> = {
  permission: "inventory.transfers.validate", module: "inventory", input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const t = await lockTransfer(tx, input.id);
    if (t.status !== "DRAFT") throw new ActionError("CONFLICT", "errors.already_validated");
    if (!t.lines.length) throw new ActionError("CONFLICT", "errors.empty_document");
    await activeWarehouse(tx, t.fromWarehouseId);
    await activeWarehouse(tx, t.toWarehouseId);
    const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: t.date }, endDate: { gte: t.date } }, select: { id: true, status: true } });
    if (!fy) throw new ActionError("CONFLICT", "errors.fiscal_year_missing");
    if (fy.status !== "OPEN") throw new ActionError("CONFLICT", "errors.fiscal_year_closed");
    let number: string;
    try {
      number = await nextNumber(tx, { docType: "STOCK_TRANSFER", fiscalYearId: fy.id, branchId: null, date: t.date });
    } catch (e) {
      if (e instanceof SequenceNotFoundError) throw new ActionError("CONFLICT", "errors.sequence_missing");
      throw e;
    }
    await tx.stockTransfer.update({ where: { id: t.id }, data: { status: "SHIPPED", number, shippedAt: new Date() } });
    const products = new Map((await tx.product.findMany({ where: { id: { in: t.lines.map((l) => l.productId) } }, select: { id: true, reference: true, tracking: true } })).map((p) => [p.id, p]));
    // Stable order (product, then lot): two transfers lock the levels in the same order.
    const lines = [...t.lines].sort((a, b) => a.productId.localeCompare(b.productId) || (a.lotId ?? "").localeCompare(b.lotId ?? "") || a.position - b.position);
    for (const l of lines) {
      const p = products.get(l.productId)!;
      const base = { productId: l.productId, warehouseId: t.fromWarehouseId, kind: "TRANSFER_OUT" as const, date: t.date, label: `Transfert ${number}`, transferId: t.id };
      if (p.tracking === "NONE") { await applyMove(tx, ctx, { ...base, quantity: l.quantity.toString() }); continue; }
      const chosen = l.lotId ? [{ productId: l.productId, lotId: l.lotId, quantity: l.quantity.toString() }] : undefined;
      for (const a of await exitAllocations(tx, p, t.fromWarehouseId, l.quantity.toString(), chosen)) await applyMove(tx, ctx, { ...base, quantity: a.quantity, lotId: a.lotId });
    }
    await recordAudit(tx, ctx, { action: "inventory.transfer_shipped", entity: "stock_transfer", entityId: t.id, after: { number } });
    return { number };
  },
};

/** Moves of a shipped transfer coming back in: into the arrival warehouse (received) or the departure one (cancelled). */
async function bringBack(tx: Tx, ctx: { tenantId: string; membershipId: string }, t: { id: string; number: string | null; toWarehouseId: string }, kind: "TRANSFER_IN" | "TRANSFER_CANCEL") {
  const outs = await tx.stockMove.findMany({ where: { transferId: t.id, kind: "TRANSFER_OUT" }, orderBy: [{ productId: "asc" }, { lotId: "asc" }, { createdAt: "asc" }] });
  const today = casablancaToday();
  for (const o of outs) {
    await applyMove(tx, ctx, {
      productId: o.productId, warehouseId: kind === "TRANSFER_IN" ? t.toWarehouseId : o.warehouseId, kind, quantity: o.quantity.toString(), value: o.value.toString(),
      date: today, label: `${kind === "TRANSFER_IN" ? "Réception" : "Annulation"} transfert ${t.number}`, transferId: t.id, lotId: o.lotId,
    });
  }
}

export const receiveTransferSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "inventory.transfers.validate", module: "inventory", input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const t = await lockTransfer(tx, input.id);
    if (t.status !== "SHIPPED") throw new ActionError("CONFLICT", "errors.transfer_not_shipped");
    await activeWarehouse(tx, t.toWarehouseId);
    await tx.stockTransfer.update({ where: { id: t.id }, data: { status: "RECEIVED", receivedAt: new Date() } });
    await bringBack(tx, ctx, t, "TRANSFER_IN");
    await recordAudit(tx, ctx, { action: "inventory.transfer_received", entity: "stock_transfer", entityId: t.id, after: { number: t.number } });
    return { id: t.id };
  },
};

export const cancelTransferSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "inventory.transfers.cancel", module: "inventory", input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const t = await lockTransfer(tx, input.id);
    if (t.status !== "SHIPPED") throw new ActionError("CONFLICT", "errors.transfer_not_shipped");
    await tx.stockTransfer.update({ where: { id: t.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    await bringBack(tx, ctx, t, "TRANSFER_CANCEL");
    await recordAudit(tx, ctx, { action: "inventory.transfer_cancelled", entity: "stock_transfer", entityId: t.id, before: { number: t.number } });
    return { id: t.id };
  },
};

export type TransferRow = { id: string; number: string | null; status: StockTransferStatus; date: Date; from: string; to: string; lines: number };
const listInput = z.object({ status: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["DRAFT", "SHIPPED", "RECEIVED", "CANCELLED"]).optional()) });
export const listTransfersSpec: ActionSpec<z.output<typeof listInput>, TransferRow[]> = {
  permission: "inventory.transfers.view", module: "inventory", input: listInput as unknown as z.ZodType<z.output<typeof listInput>>,
  handler: async ({ input, tx }) => {
    const rows = await tx.stockTransfer.findMany({ where: input.status ? { status: input.status } : {}, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 500, include: { _count: { select: { lines: true } } } });
    const w = new Map((await tx.warehouse.findMany({ select: { id: true, code: true, name: true } })).map((x) => [x.id, `${x.code} — ${x.name}`]));
    return rows.map((r) => ({ id: r.id, number: r.number, status: r.status, date: r.date, from: w.get(r.fromWarehouseId) ?? "", to: w.get(r.toWarehouseId) ?? "", lines: r._count.lines }));
  },
};

export type TransferDetail = {
  id: string; number: string | null; status: StockTransferStatus; date: Date; notes: string | null; fromWarehouseId: string; toWarehouseId: string; from: string; to: string;
  shippedAt: Date | null; receivedAt: Date | null; cancelledAt: Date | null;
  lines: { productId: string; reference: string; name: string; unit: string; lotId: string | null; lot: string | null; quantity: string }[];
  moves: { reference: string; lot: string | null; quantity: string; value: string | null }[];
};
export const getTransferSpec: ActionSpec<z.infer<typeof idSchema>, TransferDetail> = {
  permission: "inventory.transfers.view", module: "inventory", input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const t = await tx.stockTransfer.findUnique({ where: { id: input.id }, include: { lines: { orderBy: { position: "asc" } } } });
    if (!t) throw new ActionError("NOT_FOUND", "errors.notFound");
    const costs = ctx.permissions.has("catalog.costs.view");
    const outs = await tx.stockMove.findMany({ where: { transferId: t.id, kind: "TRANSFER_OUT" }, orderBy: { createdAt: "asc" } });
    const productIds = [...new Set([...t.lines.map((l) => l.productId), ...outs.map((o) => o.productId)])];
    const products = new Map((await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, reference: true, name: true, unit: true } })).map((p) => [p.id, p]));
    const lotIds = [...new Set([...t.lines.map((l) => l.lotId), ...outs.map((o) => o.lotId)].filter((x): x is string => Boolean(x)))];
    const lots = new Map((await tx.stockLot.findMany({ where: { id: { in: lotIds } }, select: { id: true, number: true } })).map((l) => [l.id, l.number]));
    const w = new Map((await tx.warehouse.findMany({ select: { id: true, code: true, name: true } })).map((x) => [x.id, `${x.code} — ${x.name}`]));
    return {
      id: t.id, number: t.number, status: t.status, date: t.date, notes: t.notes, fromWarehouseId: t.fromWarehouseId, toWarehouseId: t.toWarehouseId,
      from: w.get(t.fromWarehouseId) ?? "", to: w.get(t.toWarehouseId) ?? "", shippedAt: t.shippedAt, receivedAt: t.receivedAt, cancelledAt: t.cancelledAt,
      lines: t.lines.map((l) => ({ productId: l.productId, reference: products.get(l.productId)?.reference ?? "", name: products.get(l.productId)?.name ?? "", unit: products.get(l.productId)?.unit ?? "", lotId: l.lotId, lot: l.lotId ? lots.get(l.lotId) ?? null : null, quantity: l.quantity.toFixed(3) })),
      moves: outs.map((o) => ({ reference: products.get(o.productId)?.reference ?? "", lot: o.lotId ? lots.get(o.lotId) ?? null : null, quantity: o.quantity.toFixed(3), value: costs ? o.value.toFixed(2) : null })),
    };
  },
};
