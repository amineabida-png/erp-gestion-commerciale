import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday, getApplicableVatRates, type ApplicableRate } from "@/platform/fiscal/rates";
import { can } from "@/platform/permissions/can";
import type { Permission } from "@/platform/permissions/catalog";
import { escapeLike } from "@/lib/search";
import { idSchema } from "@/modules/settings/shared";
import { computeTotals } from "@/modules/sales/totals";
import { supplierInvoiceBalances } from "@/modules/purchases/payments/specs";
import { createPurchaseDraftInput, purchaseListInput, updatePurchaseDraftInput, type PurchaseDraftInput, type PurchaseLineInput } from "./schemas";
import { PURCHASE_DOC_CONFIG, PURCHASE_DOC_TYPES, type PurchaseDocType } from "./types";

export const PURCHASES_PAGE_SIZE = 30;

export type PurchaseDocRow = {
  id: string; type: PurchaseDocType; status: "DRAFT" | "VALIDATED" | "CANCELLED"; number: string | null; supplierReference: string | null;
  date: string; supplierId: string; supplierName: string; totalTtc: string;
};
export type PurchaseLine = {
  id: string; position: number; productId: string | null; description: string; unit: string; quantity: string;
  unitPriceHt: string; discountPercent: string; vatCode: string; vatRate: string; lineHt: string; sourceLineId: string | null;
};
export type PurchaseDocDetail = PurchaseDocRow & {
  dueDate: string | null; paymentMode: string | null; notes: string | null; totalHt: string; totalVat: string;
  /** Loi 69-21: delivery date, start of the term, invoice in dispute before the court. */
  deliveryDate: string | null; termStart: string | null; inDispute: boolean;
  sourceDocumentId: string | null; sourceDocument: { id: string; type: PurchaseDocType; number: string | null } | null;
  supplierSnapshot: Record<string, unknown> | null; validatedAt: Date | null; cancelledAt: Date | null;
  attachmentName: string | null; lines: PurchaseLine[];
  vatTotals: { vatCode: string; vatRate: string; baseHt: string; vatAmount: string }[];
  /** Validated invoice: validated credit notes drawn from it, validated payments, and what is left (same balance as the payment form). */
  credited: string | null; paid: string | null; remaining: string | null;
};
export type PurchaseEditorOptions = {
  suppliers: { id: string; code: string; name: string }[];
  /** purchasePriceHt only for whoever may see costs (catalog.costs.view). */
  products: { id: string; reference: string; name: string; unit: string; purchasePriceHt: string | null; vatCode: string }[];
  vatRates: { code: string; label: Record<string, string>; ratePercent: string; status: string }[];
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const perm = (type: PurchaseDocType, action: string) => `${PURCHASE_DOC_CONFIG[type].resource}.${action}` as Permission;
const lineError = (key: string) => new ActionError("VALIDATION", "errors.validation", { lines: [key] });

/** Re-reads the supplier through RLS (foreign keys bypass it) and requires it active. */
export async function assertSupplier(tx: Tx, supplierId: string) {
  const s = await tx.supplier.findUnique({ where: { id: supplierId }, select: { active: true } });
  if (!s) throw new ActionError("NOT_FOUND", "errors.notFound", { supplierId: ["errors.notFound"] });
  if (!s.active) throw new ActionError("VALIDATION", "errors.validation", { supplierId: ["errors.supplier_archived"] });
}

/** Checks products (through RLS) and VAT codes in force on the date, recomputes totals and writes lines + per-rate totals. */
export async function writePurchaseLines(
  tx: Tx, tenantId: string, documentId: string, date: Date,
  lines: (Omit<PurchaseLineInput, "sourceLineId"> & { sourceLineId?: string | null; vatRate?: string })[],
  opts: { keepVatRates?: boolean } = {},
) {
  const rates = await getApplicableVatRates(tx, date);
  const byCode = new Map<string, ApplicableRate>(rates.map((r) => [r.code, r]));
  const productIds = [...new Set(lines.map((l) => l.productId).filter((x): x is string => !!x))];
  const products = productIds.length ? await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, active: true } }) : [];
  const productById = new Map(products.map((p) => [p.id, p]));
  const resolved = lines.map((l) => {
    if (l.productId) {
      const p = productById.get(l.productId);
      if (!p) throw new ActionError("NOT_FOUND", "errors.notFound", { lines: ["errors.notFound"] });
      if (!p.active && !l.sourceLineId) throw lineError("errors.product_archived");
    }
    const rate = opts.keepVatRates && l.vatRate ? l.vatRate : byCode.get(l.vatCode)?.ratePercent;
    if (rate === undefined) throw lineError("errors.vat_code_invalid");
    return { ...l, vatRate: rate };
  });
  const totals = computeTotals(resolved);
  if (resolved.length) {
    await tx.purchaseDocumentLine.createMany({
      data: resolved.map((l, i) => ({
        tenantId, documentId, position: i + 1, productId: l.productId ?? null, description: l.description, unit: l.unit,
        quantity: l.quantity, unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent, vatCode: l.vatCode, vatRate: l.vatRate,
        lineHt: totals.lines[i].lineHt, sourceLineId: l.sourceLineId ?? null,
      })),
    });
    await tx.purchaseDocumentVatTotal.createMany({ data: totals.vat.map((v) => ({ tenantId, documentId, ...v })) });
  }
  await tx.purchaseDocument.update({ where: { id: documentId }, data: { totalHt: totals.totalHt, totalVat: totals.totalVat, totalTtc: totals.totalTtc } });
  return totals;
}

const headerData = (i: PurchaseDraftInput) => ({
  supplierId: i.supplierId, date: i.date, supplierReference: i.supplierReference ?? null, deliveryDate: i.deliveryDate ?? null, paymentMode: i.paymentMode ?? null, notes: i.notes ?? null,
});

export async function loadOwnPurchase(tx: Tx, type: PurchaseDocType, id: string) {
  const d = await tx.purchaseDocument.findUnique({ where: { id }, select: { id: true, type: true, status: true, number: true, date: true, supplierId: true, sourceDocumentId: true } });
  if (!d || d.type !== type) throw new ActionError("NOT_FOUND", "errors.notFound");
  return d;
}

async function loadDraftForUpdate(tx: Tx, type: PurchaseDocType, id: string) {
  await tx.$queryRaw`SELECT id FROM purchase_document WHERE id = ${id}::uuid FOR UPDATE`;
  const d = await loadOwnPurchase(tx, type, id);
  if (d.status !== "DRAFT") throw new ActionError("CONFLICT", "errors.document_not_draft");
  return d;
}

function makeSpecs(type: PurchaseDocType) {
  const list: ActionSpec<z.output<typeof purchaseListInput>, { rows: PurchaseDocRow[]; total: number; pageSize: number }> = {
    permission: perm(type, "view"),
    module: "purchases",
    input: purchaseListInput as unknown as z.ZodType<z.output<typeof purchaseListInput>>,
    handler: async ({ input, tx }) => {
      const like = input.q ? escapeLike(input.q) : undefined;
      const where = {
        type,
        ...(input.status ? { status: input.status } : {}),
        ...(input.supplierId ? { supplierId: input.supplierId } : {}),
        ...(like ? { OR: [
          { number: { contains: like, mode: "insensitive" as const } },
          { supplierReference: { contains: like, mode: "insensitive" as const } },
          { supplier: { name: { contains: like, mode: "insensitive" as const } } },
          { supplier: { code: { contains: like, mode: "insensitive" as const } } },
        ] } : {}),
      };
      const total = await tx.purchaseDocument.count({ where });
      const rows = await tx.purchaseDocument.findMany({
        where, orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: { id: true, type: true, status: true, number: true, supplierReference: true, date: true, supplierId: true, totalTtc: true, supplier: { select: { name: true } } },
        skip: (input.page - 1) * PURCHASES_PAGE_SIZE, take: PURCHASES_PAGE_SIZE,
      });
      return {
        rows: rows.map((r) => ({ id: r.id, type: r.type, status: r.status, number: r.number, supplierReference: r.supplierReference, date: ymd(r.date), supplierId: r.supplierId, supplierName: r.supplier.name, totalTtc: r.totalTtc.toFixed(2) })),
        total, pageSize: PURCHASES_PAGE_SIZE,
      };
    },
  };

  const get: ActionSpec<z.infer<typeof idSchema>, PurchaseDocDetail> = {
    permission: perm(type, "view"),
    module: "purchases",
    input: idSchema,
    handler: async ({ input, tx }) => {
      const d = await tx.purchaseDocument.findUnique({ where: { id: input.id } });
      if (!d || d.type !== type) throw new ActionError("NOT_FOUND", "errors.notFound");
      const supplier = await tx.supplier.findUniqueOrThrow({ where: { id: d.supplierId }, select: { name: true } });
      const sourceDocument = d.sourceDocumentId
        ? await tx.purchaseDocument.findUnique({ where: { id: d.sourceDocumentId }, select: { id: true, type: true, number: true } })
        : null;
      const lines = await tx.purchaseDocumentLine.findMany({ where: { documentId: d.id }, orderBy: { position: "asc" } });
      const vatTotals = await tx.purchaseDocumentVatTotal.findMany({ where: { documentId: d.id } });
      const order = [...new Set(lines.map((l) => l.vatCode))];
      const balance = type === "INVOICE" && d.status === "VALIDATED" ? (await supplierInvoiceBalances(tx, [d.id])).get(d.id) ?? null : null;
      return {
        id: d.id, type: d.type, status: d.status, number: d.number, supplierReference: d.supplierReference, date: ymd(d.date),
        supplierId: d.supplierId, supplierName: supplier.name, totalTtc: d.totalTtc.toFixed(2), totalHt: d.totalHt.toFixed(2), totalVat: d.totalVat.toFixed(2),
        dueDate: d.dueDate ? ymd(d.dueDate) : null, paymentMode: d.paymentMode, notes: d.notes,
        deliveryDate: d.deliveryDate ? ymd(d.deliveryDate) : null, termStart: d.termStart ? ymd(d.termStart) : null, inDispute: d.inDispute,
        sourceDocumentId: d.sourceDocumentId, sourceDocument, supplierSnapshot: d.supplierSnapshot as Record<string, unknown> | null,
        validatedAt: d.validatedAt, cancelledAt: d.cancelledAt, attachmentName: d.attachmentName,
        lines: lines.map((l) => ({
          id: l.id, position: l.position, productId: l.productId, description: l.description, unit: l.unit, quantity: l.quantity.toString(),
          unitPriceHt: l.unitPriceHt.toFixed(2), discountPercent: l.discountPercent.toFixed(2), vatCode: l.vatCode, vatRate: l.vatRate.toFixed(2),
          lineHt: l.lineHt.toFixed(2), sourceLineId: l.sourceLineId,
        })),
        vatTotals: [...vatTotals].sort((a, b) => order.indexOf(a.vatCode) - order.indexOf(b.vatCode))
          .map((v) => ({ vatCode: v.vatCode, vatRate: v.vatRate.toFixed(2), baseHt: v.baseHt.toFixed(2), vatAmount: v.vatAmount.toFixed(2) })),
        credited: balance?.credited ?? null, paid: balance?.paid ?? null, remaining: balance?.remaining ?? null,
      };
    },
  };

  const createDraft: ActionSpec<PurchaseDraftInput, { id: string }> = {
    permission: perm(type, "create"),
    module: "purchases",
    input: createPurchaseDraftInput as unknown as z.ZodType<PurchaseDraftInput>,
    handler: async ({ ctx, input, tx }) => {
      // A supplier credit note is only drawn from a validated supplier invoice.
      if (type === "CREDIT_NOTE") throw new ActionError("CONFLICT", "errors.credit_note_requires_invoice");
      await assertSupplier(tx, input.supplierId);
      const d = await tx.purchaseDocument.create({
        data: { tenantId: ctx.tenantId, type, status: "DRAFT", ...headerData(input), createdById: ctx.membershipId || null },
        select: { id: true },
      });
      await writePurchaseLines(tx, ctx.tenantId, d.id, input.date, input.lines.map((l) => ({ ...l, sourceLineId: null })));
      await recordAudit(tx, ctx, { action: "purchases.document.draft_created", entity: "purchase_document", entityId: d.id, after: { type } });
      return { id: d.id };
    },
  };

  const updateDraft: ActionSpec<PurchaseDraftInput & { id: string }, { id: string }> = {
    permission: perm(type, "update"),
    module: "purchases",
    input: updatePurchaseDraftInput as unknown as z.ZodType<PurchaseDraftInput & { id: string }>,
    handler: async ({ ctx, input, tx }) => {
      const before = await loadDraftForUpdate(tx, type, input.id);
      // A derived document keeps its source's supplier; its line links must point into that source.
      const supplierId = before.sourceDocumentId ? before.supplierId : input.supplierId;
      await assertSupplier(tx, supplierId);
      if (before.sourceDocumentId) {
        const src = await tx.purchaseDocumentLine.findMany({ where: { documentId: before.sourceDocumentId }, select: { id: true } });
        const ids = new Set(src.map((l) => l.id));
        if (input.lines.some((l) => l.sourceLineId && !ids.has(l.sourceLineId))) throw new ActionError("VALIDATION", "errors.source_line_invalid", { lines: ["errors.source_line_invalid"] });
      }
      const lines = input.lines.map((l) => ({ ...l, sourceLineId: before.sourceDocumentId ? l.sourceLineId ?? null : null }));
      await tx.purchaseDocumentVatTotal.deleteMany({ where: { documentId: input.id } });
      await tx.purchaseDocumentLine.deleteMany({ where: { documentId: input.id } });
      await tx.purchaseDocument.update({ where: { id: input.id }, data: headerData({ ...input, supplierId }) });
      if (type === "CREDIT_NOTE") {
        // A credit note keeps the VAT rate of the invoice line it credits.
        const ids = lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
        const src = ids.length ? await tx.purchaseDocumentLine.findMany({ where: { id: { in: ids } }, select: { id: true, vatRate: true } }) : [];
        const rate = new Map(src.map((l) => [l.id, l.vatRate.toFixed(2)]));
        await writePurchaseLines(tx, ctx.tenantId, input.id, input.date, lines.map((l) => ({ ...l, vatRate: l.sourceLineId ? rate.get(l.sourceLineId) : undefined })), { keepVatRates: true });
      } else {
        await writePurchaseLines(tx, ctx.tenantId, input.id, input.date, lines);
      }
      await recordAudit(tx, ctx, { action: "purchases.document.draft_updated", entity: "purchase_document", entityId: input.id, before: { supplierId: before.supplierId } });
      return { id: input.id };
    },
  };

  const deleteDraft: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
    permission: perm(type, "update"),
    module: "purchases",
    input: idSchema,
    handler: async ({ ctx, input, tx }) => {
      await loadDraftForUpdate(tx, type, input.id);
      await tx.purchaseDocument.delete({ where: { id: input.id } });
      await recordAudit(tx, ctx, { action: "purchases.document.draft_deleted", entity: "purchase_document", entityId: input.id, before: { type } });
      return { id: input.id };
    },
  };

  const options: ActionSpec<Record<string, never>, PurchaseEditorOptions> = {
    permission: perm(type, "create"),
    module: "purchases",
    input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
    handler: async ({ ctx, tx }) => {
      const suppliers = await tx.supplier.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true }, take: 5000 });
      const showCost = can(ctx.permissions, "catalog.costs.view");
      const products = await tx.product.findMany({
        where: { active: true }, orderBy: { name: "asc" }, take: 5000,
        select: { id: true, reference: true, name: true, unit: true, purchasePriceHt: true, vatCode: true },
      });
      const vatRates = (await getApplicableVatRates(tx, casablancaToday())).map((r) => ({ code: r.code, label: r.label, ratePercent: r.ratePercent, status: r.status }));
      return { suppliers, products: products.map((p) => ({ ...p, purchasePriceHt: showCost ? (p.purchasePriceHt?.toFixed(2) ?? null) : null })), vatRates };
    },
  };

  return { list, get, createDraft, updateDraft, deleteDraft, options };
}

export const purchaseSpecs = Object.fromEntries(PURCHASE_DOC_TYPES.map((t) => [t, makeSpecs(t)])) as Record<PurchaseDocType, ReturnType<typeof makeSpecs>>;
export { perm as purchasePermission };
