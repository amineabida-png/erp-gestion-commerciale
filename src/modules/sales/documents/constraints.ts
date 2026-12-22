import Decimal from "decimal.js";
import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";
import type { SalesDocType } from "./types";

/** Allowed chains: source type → target types. */
export const TRANSFORMS: Record<SalesDocType, readonly SalesDocType[]> = {
  QUOTE: ["SALES_ORDER"],
  SALES_ORDER: ["DELIVERY", "INVOICE"],
  DELIVERY: ["INVOICE"],
  INVOICE: ["CREDIT_NOTE"],
  CREDIT_NOTE: [],
};

type SourceLine = { id: string; quantity: Decimal; sourceLineId: string | null };

/** Σ quantities of lines of VALIDATED documents of `targetType` derived from each of `lineIds` (optionally excluding one document). */
async function derivedQuantities(tx: Tx, lineIds: string[], targetType: SalesDocType, excludeDocumentId?: string) {
  if (!lineIds.length) return new Map<string, Decimal>();
  const rows = await tx.salesDocumentLine.groupBy({
    by: ["sourceLineId"],
    where: { sourceLineId: { in: lineIds }, document: { type: targetType, status: "VALIDATED", ...(excludeDocumentId ? { id: { not: excludeDocumentId } } : {}) } },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.sourceLineId as string, new Decimal(r._sum.quantity?.toString() ?? "0")]));
}

/**
 * Remaining quantity of each line of a VALIDATED source for a target type.
 * Invoices are capped against the ORDER line whether invoiced directly or through its deliveries.
 */
export async function remainingQuantities(tx: Tx, sourceType: SalesDocType, lines: SourceLine[], targetType: SalesDocType, excludeDocumentId?: string) {
  const ids = lines.map((l) => l.id);
  const direct = await derivedQuantities(tx, ids, targetType, excludeDocumentId);
  const remaining = new Map(lines.map((l) => [l.id, l.quantity.minus(direct.get(l.id) ?? 0)]));
  if (targetType !== "INVOICE") return remaining;

  // Order lines at the root of each source line (the line itself for an order, its source for a delivery).
  const orderLineOf = new Map(lines.map((l) => [l.id, sourceType === "SALES_ORDER" ? l.id : l.sourceLineId]));
  const orderLineIds = [...new Set([...orderLineOf.values()].filter((x): x is string => !!x))];
  if (!orderLineIds.length) return remaining;
  const orderLines = await tx.salesDocumentLine.findMany({ where: { id: { in: orderLineIds } }, select: { id: true, quantity: true } });
  const deliveryLines = await tx.salesDocumentLine.findMany({
    where: { sourceLineId: { in: orderLineIds }, document: { type: "DELIVERY", status: "VALIDATED" } },
    select: { id: true, sourceLineId: true },
  });
  const invoicedDirect = await derivedQuantities(tx, orderLineIds, "INVOICE", excludeDocumentId);
  const invoicedViaDelivery = await derivedQuantities(tx, deliveryLines.map((d) => d.id), "INVOICE", excludeDocumentId);
  const invoicedForOrder = new Map<string, Decimal>(orderLineIds.map((id) => [id, invoicedDirect.get(id) ?? new Decimal(0)]));
  for (const d of deliveryLines) {
    const k = d.sourceLineId as string;
    invoicedForOrder.set(k, (invoicedForOrder.get(k) ?? new Decimal(0)).plus(invoicedViaDelivery.get(d.id) ?? 0));
  }
  for (const l of lines) {
    const root = orderLineOf.get(l.id);
    const ol = orderLines.find((o) => o.id === root);
    if (!root || !ol) continue;
    const orderRest = new Decimal(ol.quantity.toString()).minus(invoicedForOrder.get(root) ?? 0);
    remaining.set(l.id, Decimal.min(remaining.get(l.id) ?? 0, orderRest));
  }
  return remaining;
}

export async function loadSource(tx: Tx, sourceId: string, lock = false) {
  if (lock) await tx.$queryRaw`SELECT id FROM sales_document WHERE id = ${sourceId}::uuid FOR UPDATE`;
  return tx.salesDocument.findUnique({ where: { id: sourceId }, include: { lines: { orderBy: { position: "asc" } } } });
}
export const toSourceLines = (lines: { id: string; quantity: { toString(): string }; sourceLineId: string | null }[]): SourceLine[] =>
  lines.map((l) => ({ id: l.id, quantity: new Decimal(l.quantity.toString()), sourceLineId: l.sourceLineId }));

/** Checked again when the target document is validated: a sibling may have consumed the remainder since. */
export async function checkDerivedConstraints(tx: Tx, documentId: string) {
  const doc = await tx.salesDocument.findUniqueOrThrow({ where: { id: documentId }, include: { lines: true } });
  if (doc.type === "CREDIT_NOTE" && !doc.sourceDocumentId) throw new ActionError("CONFLICT", "errors.credit_note_requires_invoice");
  if (!doc.sourceDocumentId) return;
  const source = await loadSource(tx, doc.sourceDocumentId, true); // serialises sibling validations
  if (!source || source.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.source_not_validated");
  if (source.customerId !== doc.customerId) throw new ActionError("CONFLICT", "errors.customer_must_match_source");
  if (doc.type === "INVOICE" && source.type === "DELIVERY") {
    // The invoice cap lives on the order: lock the order too, so an invoice made directly from it waits (order after
    // delivery: the direct path locks only the order, so no lock cycle).
    const orderLineIds = source.lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
    const orders = orderLineIds.length
      ? await tx.salesDocumentLine.findMany({ where: { id: { in: orderLineIds } }, select: { documentId: true }, distinct: ["documentId"] })
      : [];
    for (const id of orders.map((o) => o.documentId).sort()) await tx.$queryRaw`SELECT id FROM sales_document WHERE id = ${id}::uuid FOR UPDATE`;
  }
  const remaining = await remainingQuantities(tx, source.type, toSourceLines(source.lines), doc.type, doc.id);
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
