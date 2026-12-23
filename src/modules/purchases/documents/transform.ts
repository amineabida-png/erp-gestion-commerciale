import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { can } from "@/platform/permissions/can";
import { quantitySchema } from "@/modules/sales/documents/schemas";
import { assertSupplier, purchasePermission, writePurchaseLines } from "./specs";
import type { PurchaseDocType } from "./types";

/** Allowed chains: request → order → receipt and/or invoice → credit note. */
export const PURCHASE_TRANSFORMS: Record<PurchaseDocType, readonly PurchaseDocType[]> = {
  REQUEST: ["ORDER"],
  ORDER: ["RECEIPT", "INVOICE"],
  RECEIPT: ["INVOICE"],
  INVOICE: ["CREDIT_NOTE"],
  CREDIT_NOTE: [],
};

type SourceLine = { id: string; quantity: Decimal; sourceLineId: string | null };

async function derivedQuantities(tx: Tx, lineIds: string[], targetType: PurchaseDocType, excludeDocumentId?: string) {
  if (!lineIds.length) return new Map<string, Decimal>();
  const rows = await tx.purchaseDocumentLine.groupBy({
    by: ["sourceLineId"],
    where: { sourceLineId: { in: lineIds }, document: { type: targetType, status: "VALIDATED", ...(excludeDocumentId ? { id: { not: excludeDocumentId } } : {}) } },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.sourceLineId as string, new Decimal(r._sum.quantity?.toString() ?? "0")]));
}

/**
 * Remaining quantity of each line of a VALIDATED source for a target type. Invoices are capped against the ORDER line,
 * whether invoiced directly or through its receipts (same rule as sales invoices and delivery notes).
 */
export async function purchaseRemainingQuantities(tx: Tx, sourceType: PurchaseDocType, lines: SourceLine[], targetType: PurchaseDocType, excludeDocumentId?: string) {
  const direct = await derivedQuantities(tx, lines.map((l) => l.id), targetType, excludeDocumentId);
  const remaining = new Map(lines.map((l) => [l.id, l.quantity.minus(direct.get(l.id) ?? 0)]));
  if (targetType !== "INVOICE") return remaining;
  const orderLineOf = new Map(lines.map((l) => [l.id, sourceType === "ORDER" ? l.id : sourceType === "RECEIPT" ? l.sourceLineId : null]));
  const orderLineIds = [...new Set([...orderLineOf.values()].filter((x): x is string => !!x))];
  if (!orderLineIds.length) return remaining;
  const orderLines = await tx.purchaseDocumentLine.findMany({ where: { id: { in: orderLineIds } }, select: { id: true, quantity: true } });
  const receiptLines = await tx.purchaseDocumentLine.findMany({
    where: { sourceLineId: { in: orderLineIds }, document: { type: "RECEIPT", status: "VALIDATED" } }, select: { id: true, sourceLineId: true },
  });
  const invoicedDirect = await derivedQuantities(tx, orderLineIds, "INVOICE", excludeDocumentId);
  const invoicedViaReceipt = await derivedQuantities(tx, receiptLines.map((r) => r.id), "INVOICE", excludeDocumentId);
  const invoicedForOrder = new Map<string, Decimal>(orderLineIds.map((id) => [id, invoicedDirect.get(id) ?? new Decimal(0)]));
  for (const r of receiptLines) {
    const k = r.sourceLineId as string;
    invoicedForOrder.set(k, (invoicedForOrder.get(k) ?? new Decimal(0)).plus(invoicedViaReceipt.get(r.id) ?? 0));
  }
  for (const l of lines) {
    const root = orderLineOf.get(l.id);
    const ol = orderLines.find((o) => o.id === root);
    if (!root || !ol) continue;
    remaining.set(l.id, Decimal.min(remaining.get(l.id) ?? 0, new Decimal(ol.quantity.toString()).minus(invoicedForOrder.get(root) ?? 0)));
  }
  return remaining;
}

export async function loadPurchaseSource(tx: Tx, sourceId: string, lock = false) {
  if (lock) await tx.$queryRaw`SELECT id FROM purchase_document WHERE id = ${sourceId}::uuid FOR UPDATE`;
  return tx.purchaseDocument.findUnique({ where: { id: sourceId }, include: { lines: { orderBy: { position: "asc" } } } });
}
export const toSourceLines = (lines: { id: string; quantity: { toString(): string }; sourceLineId: string | null }[]): SourceLine[] =>
  lines.map((l) => ({ id: l.id, quantity: new Decimal(l.quantity.toString()), sourceLineId: l.sourceLineId }));

/** Checked again when the derived document is validated: a sibling may have consumed the remainder since. */
export async function checkPurchaseDerived(tx: Tx, documentId: string) {
  const doc = await tx.purchaseDocument.findUniqueOrThrow({ where: { id: documentId }, include: { lines: true } });
  if (doc.type === "CREDIT_NOTE" && !doc.sourceDocumentId) throw new ActionError("CONFLICT", "errors.credit_note_requires_invoice");
  if (!doc.sourceDocumentId) return;
  const source = await loadPurchaseSource(tx, doc.sourceDocumentId, true);
  if (!source || source.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.source_not_validated");
  if (source.supplierId !== doc.supplierId) throw new ActionError("CONFLICT", "errors.supplier_must_match_source");
  if (doc.type === "INVOICE" && source.type === "RECEIPT") {
    const orderLineIds = source.lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
    const orders = orderLineIds.length ? await tx.purchaseDocumentLine.findMany({ where: { id: { in: orderLineIds } }, select: { documentId: true }, distinct: ["documentId"] }) : [];
    for (const id of orders.map((o) => o.documentId).sort()) await tx.$queryRaw`SELECT id FROM purchase_document WHERE id = ${id}::uuid FOR UPDATE`;
  }
  const remaining = await purchaseRemainingQuantities(tx, source.type, toSourceLines(source.lines), doc.type, doc.id);
  const asked = new Map<string, Decimal>();
  for (const l of doc.lines) {
    if (!l.sourceLineId) {
      if (doc.type === "CREDIT_NOTE") throw new ActionError("CONFLICT", "errors.credit_note_must_match_invoice");
      continue;
    }
    if (!remaining.has(l.sourceLineId)) throw new ActionError("CONFLICT", "errors.quantity_exceeds_remaining");
    asked.set(l.sourceLineId, (asked.get(l.sourceLineId) ?? new Decimal(0)).plus(l.quantity.toString()));
    if (doc.type === "CREDIT_NOTE") {
      const il = source.lines.find((s) => s.id === l.sourceLineId)!;
      const same = il.unitPriceHt.equals(l.unitPriceHt) && il.discountPercent.equals(l.discountPercent) && il.vatCode === l.vatCode && il.vatRate.equals(l.vatRate);
      if (!same) throw new ActionError("CONFLICT", "errors.credit_note_must_match_invoice");
    }
  }
  for (const [lineId, qty] of asked) if (qty.greaterThan(remaining.get(lineId) ?? 0)) throw new ActionError("CONFLICT", "errors.quantity_exceeds_remaining");
}

const transformInput = z.object({
  sourceId: z.uuid(),
  lines: z.array(z.object({ sourceLineId: z.uuid(), quantity: quantitySchema })).max(200).optional(),
});
type TransformInput = z.output<typeof transformInput>;

function makeTransform(target: PurchaseDocType): ActionSpec<TransformInput, { id: string }> {
  return {
    permission: purchasePermission(target, "create"),
    module: "purchases",
    input: transformInput as unknown as z.ZodType<TransformInput>,
    handler: async ({ ctx, input, tx }) => {
      const source = await loadPurchaseSource(tx, input.sourceId);
      if (!source || !can(ctx.permissions, purchasePermission(source.type, "view"))) throw new ActionError("NOT_FOUND", "errors.notFound");
      if (!PURCHASE_TRANSFORMS[source.type].includes(target)) throw new ActionError("VALIDATION", "errors.transform_not_allowed");
      if (source.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.source_not_validated");
      await assertSupplier(tx, source.supplierId);
      const remaining = await purchaseRemainingQuantities(tx, source.type, toSourceLines(source.lines), target);
      const wanted = input.lines
        ? input.lines.map((l) => ({ sourceLineId: l.sourceLineId, quantity: new Decimal(l.quantity) }))
        : source.lines.map((l) => ({ sourceLineId: l.id, quantity: remaining.get(l.id) ?? new Decimal(0) })).filter((l) => l.quantity.greaterThan(0));
      if (!wanted.length) throw new ActionError("CONFLICT", "errors.nothing_remaining");
      for (const w of wanted) {
        const rest = remaining.get(w.sourceLineId);
        if (rest === undefined) throw new ActionError("NOT_FOUND", "errors.notFound");
        if (w.quantity.greaterThan(rest)) throw new ActionError("CONFLICT", "errors.quantity_exceeds_remaining");
      }
      const date = casablancaToday();
      const d = await tx.purchaseDocument.create({
        data: { tenantId: ctx.tenantId, type: target, status: "DRAFT", supplierId: source.supplierId, date, paymentMode: source.paymentMode, sourceDocumentId: source.id, createdById: ctx.membershipId || null },
        select: { id: true },
      });
      const byId = new Map(source.lines.map((l) => [l.id, l]));
      await writePurchaseLines(tx, ctx.tenantId, d.id, date, wanted.map((w) => {
        const s = byId.get(w.sourceLineId)!;
        return {
          productId: s.productId ?? undefined, description: s.description, unit: s.unit as never, quantity: w.quantity.toString(),
          unitPriceHt: s.unitPriceHt.toFixed(2), discountPercent: s.discountPercent.toFixed(2), vatCode: s.vatCode, sourceLineId: s.id, vatRate: s.vatRate.toFixed(2),
        };
      }), { keepVatRates: target === "CREDIT_NOTE" });
      await recordAudit(tx, ctx, { action: "purchases.document.transformed", entity: "purchase_document", entityId: d.id, after: { from: source.id, type: target } });
      return { id: d.id };
    },
  };
}

export const purchaseTransform = Object.fromEntries((["ORDER", "RECEIPT", "INVOICE", "CREDIT_NOTE"] as const).map((t) => [t, makeTransform(t)])) as Record<Exclude<PurchaseDocType, "REQUEST">, ActionSpec<TransformInput, { id: string }>>;

export type PurchaseRemainingView = {
  targets: PurchaseDocType[];
  lines: { id: string; position: number; description: string; unit: string; quantity: string; remaining: Partial<Record<PurchaseDocType, string>> }[];
};

function makeRemaining(source: PurchaseDocType): ActionSpec<{ id: string }, PurchaseRemainingView> {
  return {
    permission: purchasePermission(source, "view"),
    module: "purchases",
    input: z.object({ id: z.uuid() }) as unknown as z.ZodType<{ id: string }>,
    handler: async ({ input, tx }) => {
      const doc = await loadPurchaseSource(tx, input.id);
      if (!doc || doc.type !== source) throw new ActionError("NOT_FOUND", "errors.notFound");
      const targets = [...PURCHASE_TRANSFORMS[source]];
      const sl = toSourceLines(doc.lines);
      const per = new Map<PurchaseDocType, Map<string, Decimal>>();
      for (const t of targets) per.set(t, await purchaseRemainingQuantities(tx, source, sl, t));
      return {
        targets,
        lines: doc.lines.map((l) => ({
          id: l.id, position: l.position, description: l.description, unit: l.unit, quantity: l.quantity.toString(),
          remaining: Object.fromEntries(targets.map((t) => [t, per.get(t)!.get(l.id)!.toString()])),
        })),
      };
    },
  };
}

export const purchaseRemaining = Object.fromEntries((["REQUEST", "ORDER", "RECEIPT", "INVOICE"] as const).map((t) => [t, makeRemaining(t)])) as Record<"REQUEST" | "ORDER" | "RECEIPT" | "INVOICE", ActionSpec<{ id: string }, PurchaseRemainingView>>;
