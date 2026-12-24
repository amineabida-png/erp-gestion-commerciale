import { z } from "zod";
import { can } from "@/platform/permissions/can";
import type { PriceRuleView } from "@/modules/pricing/resolve";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday, getApplicableVatRates, type ApplicableRate } from "@/platform/fiscal/rates";
import type { Permission } from "@/platform/permissions/catalog";
import { escapeLike } from "@/lib/search";
import { idSchema } from "@/modules/settings/shared";
import { computeTotals } from "../totals";
import { createDraftInput, listInput, updateDraftInput, type DraftInput, type LineInput } from "./schemas";
import { SALES_DOC_CONFIG, SALES_DOC_TYPES, type SalesDocType } from "./types";

export const SALES_PAGE_SIZE = 30;

export type SalesDocRow = {
  id: string; type: SalesDocType; status: "DRAFT" | "VALIDATED" | "CANCELLED"; number: string | null; date: string;
  customerId: string; customerName: string; totalTtc: string;
};
export type SalesLine = {
  id: string; position: number; productId: string | null; description: string; unit: string; quantity: string;
  unitPriceHt: string; discountPercent: string; vatCode: string; vatRate: string; vatExemptionReason: string | null;
  lineHt: string; sourceLineId: string | null;
};
export type SalesDocDetail = SalesDocRow & {
  validUntil: string | null; dueDate: string | null; paymentMode: string | null; notes: string | null;
  /** Loi 69-21: delivery date, start of the term, verification of the service (public establishment), dispute. */
  deliveryDate: string | null; termStart: string | null; serviceVerifiedAt: string | null; inDispute: boolean;
  totalHt: string; totalVat: string; sourceDocumentId: string | null; sourceDocument: { id: string; type: SalesDocType; number: string | null } | null;
  customerSnapshot: Record<string, unknown> | null; sellerSnapshot: Record<string, unknown> | null;
  validatedAt: Date | null; cancelledAt: Date | null; lines: SalesLine[];
  vatTotals: { vatCode: string; vatRate: string; baseHt: string; vatAmount: string }[];
  /** true when a VAT rule used by a line is not validated by a chartered accountant yet. */
  usesUnverifiedRate: boolean;
};

export type EditorOptions = {
  customers: { id: string; code: string; name: string; categoryId: string | null }[];
  products: { id: string; reference: string; name: string; unit: string; salePriceHt: string; vatCode: string; categoryId: string | null }[];
  /** Customer prices (wave D), resolved in the browser when a product is picked; empty without catalog.prices.view. */
  priceRules: PriceRuleView[];
  vatRates: { code: string; label: Record<string, string>; ratePercent: string; status: string }[];
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const perm = (type: SalesDocType, action: string) => `${SALES_DOC_CONFIG[type].resource}.${action}` as Permission;
const lineError = (key: string) => new ActionError("VALIDATION", "errors.validation", { lines: [key] });

/** Re-reads the customer through RLS (foreign keys bypass it) and requires it active. */
export async function assertCustomer(tx: Tx, customerId: string) {
  const c = await tx.customer.findUnique({ where: { id: customerId }, select: { active: true } });
  if (!c) throw new ActionError("NOT_FOUND", "errors.notFound", { customerId: ["errors.notFound"] });
  if (!c.active) throw new ActionError("VALIDATION", "errors.validation", { customerId: ["errors.customer_archived"] });
}

/**
 * Checks the lines (products through RLS and active, VAT codes in force on the document date), recomputes the
 * totals on the server and writes lines + per-rate totals. The caller has removed the previous lines.
 */
export async function writeLines(
  tx: Tx, tenantId: string, documentId: string, date: Date,
  lines: (Omit<LineInput, "sourceLineId"> & { sourceLineId?: string | null; vatRate?: string })[],
  opts: { keepVatRates?: boolean } = {},
) {
  const rates = await getApplicableVatRates(tx, date);
  const byCode = new Map<string, ApplicableRate>(rates.map((r) => [r.code, r]));
  const productIds = [...new Set(lines.map((l) => l.productId).filter((x): x is string => !!x))];
  const products = productIds.length
    ? await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, active: true } })
    : [];
  const productById = new Map(products.map((p) => [p.id, p]));
  const resolved = lines.map((l) => {
    if (l.productId) {
      const p = productById.get(l.productId);
      if (!p) throw new ActionError("NOT_FOUND", "errors.notFound", { lines: ["errors.notFound"] });
      if (!p.active && !l.sourceLineId) throw lineError("errors.product_archived");
    }
    // A credit note keeps the rates of its invoice; any other line takes the rate in force on the document date.
    const rate = opts.keepVatRates && l.vatRate ? l.vatRate : byCode.get(l.vatCode)?.ratePercent;
    if (rate === undefined) throw lineError("errors.vat_code_invalid");
    return { ...l, vatRate: rate };
  });
  const totals = computeTotals(resolved);
  if (resolved.length) {
    await tx.salesDocumentLine.createMany({
      data: resolved.map((l, i) => ({
        tenantId, documentId, position: i + 1, productId: l.productId ?? null, description: l.description, unit: l.unit,
        quantity: l.quantity, unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent, vatCode: l.vatCode, vatRate: l.vatRate,
        vatExemptionReason: l.vatExemptionReason ?? null, lineHt: totals.lines[i].lineHt, sourceLineId: l.sourceLineId ?? null,
      })),
    });
    await tx.salesDocumentVatTotal.createMany({ data: totals.vat.map((v) => ({ tenantId, documentId, ...v })) });
  }
  await tx.salesDocument.update({
    where: { id: documentId },
    data: { totalHt: totals.totalHt, totalVat: totals.totalVat, totalTtc: totals.totalTtc },
  });
  return totals;
}

const headerData = (i: DraftInput) => ({
  customerId: i.customerId, date: i.date, validUntil: i.validUntil ?? null, deliveryDate: i.deliveryDate ?? null, paymentMode: i.paymentMode ?? null, notes: i.notes ?? null,
});

/** Loads a document of the given type (through RLS); NOT_FOUND for another type or another company. */
export async function loadOwnDocument(tx: Tx, type: SalesDocType, id: string) {
  const d = await tx.salesDocument.findUnique({ where: { id }, select: { id: true, type: true, status: true, number: true, date: true, customerId: true, sourceDocumentId: true } });
  if (!d || d.type !== type) throw new ActionError("NOT_FOUND", "errors.notFound");
  return d;
}

async function loadDraftForUpdate(tx: Tx, type: SalesDocType, id: string) {
  // Lock the row: a concurrent validation waits, then this edit sees the new status and stops.
  await tx.$queryRaw`SELECT id FROM sales_document WHERE id = ${id}::uuid FOR UPDATE`;
  const d = await loadOwnDocument(tx, type, id);
  if (d.status !== "DRAFT") throw new ActionError("CONFLICT", "errors.document_not_draft");
  return d;
}

function makeSpecs(type: SalesDocType) {
  const list: ActionSpec<z.output<typeof listInput>, { rows: SalesDocRow[]; total: number; pageSize: number }> = {
    permission: perm(type, "view"),
    module: "sales",
    input: listInput as unknown as z.ZodType<z.output<typeof listInput>>,
    handler: async ({ input, tx }) => {
      const like = input.q ? escapeLike(input.q) : undefined;
      const where = {
        type,
        ...(input.status ? { status: input.status } : {}),
        ...(input.customerId ? { customerId: input.customerId } : {}),
        ...(like ? { OR: [
          { number: { contains: like, mode: "insensitive" as const } },
          { customer: { name: { contains: like, mode: "insensitive" as const } } },
          { customer: { code: { contains: like, mode: "insensitive" as const } } },
        ] } : {}),
      };
      const total = await tx.salesDocument.count({ where });
      const rows = await tx.salesDocument.findMany({
        where, orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: { id: true, type: true, status: true, number: true, date: true, customerId: true, totalTtc: true, customer: { select: { name: true } } },
        skip: (input.page - 1) * SALES_PAGE_SIZE, take: SALES_PAGE_SIZE,
      });
      return {
        rows: rows.map((r) => ({ id: r.id, type: r.type, status: r.status, number: r.number, date: ymd(r.date), customerId: r.customerId, customerName: r.customer.name, totalTtc: r.totalTtc.toFixed(2) })),
        total, pageSize: SALES_PAGE_SIZE,
      };
    },
  };

  const get: ActionSpec<z.infer<typeof idSchema>, SalesDocDetail> = {
    permission: perm(type, "view"),
    module: "sales",
    input: idSchema,
    handler: async ({ input, tx }) => {
      // Sequential reads: one transaction = one connection (nested includes would query it concurrently).
      const doc = await tx.salesDocument.findUnique({ where: { id: input.id } });
      if (!doc || doc.type !== type) throw new ActionError("NOT_FOUND", "errors.notFound");
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: doc.customerId }, select: { name: true } });
      const sourceDocument = doc.sourceDocumentId
        ? await tx.salesDocument.findUnique({ where: { id: doc.sourceDocumentId }, select: { id: true, type: true, number: true } })
        : null;
      const lines = await tx.salesDocumentLine.findMany({ where: { documentId: doc.id }, orderBy: { position: "asc" } });
      const vatTotals = await tx.salesDocumentVatTotal.findMany({ where: { documentId: doc.id } });
      const d = { ...doc, customer, sourceDocument, lines, vatTotals };
      const codes = [...new Set(d.lines.map((l) => l.vatCode))];
      const unverified = codes.length ? await tx.taxRule.count({ where: { kind: "VAT", code: { in: codes }, status: "UNVERIFIED" } }) : 0;
      // Per-rate totals in first-use order of the lines (same order as computeTotals).
      const order = codes;
      return {
        id: d.id, type: d.type, status: d.status, number: d.number, date: ymd(d.date), customerId: d.customerId, customerName: d.customer.name,
        totalTtc: d.totalTtc.toFixed(2), totalHt: d.totalHt.toFixed(2), totalVat: d.totalVat.toFixed(2),
        validUntil: d.validUntil ? ymd(d.validUntil) : null, dueDate: d.dueDate ? ymd(d.dueDate) : null,
        deliveryDate: d.deliveryDate ? ymd(d.deliveryDate) : null, termStart: d.termStart ? ymd(d.termStart) : null,
        serviceVerifiedAt: d.serviceVerifiedAt ? ymd(d.serviceVerifiedAt) : null, inDispute: d.inDispute,
        paymentMode: d.paymentMode, notes: d.notes, sourceDocumentId: d.sourceDocumentId, sourceDocument: d.sourceDocument,
        customerSnapshot: d.customerSnapshot as Record<string, unknown> | null, sellerSnapshot: d.sellerSnapshot as Record<string, unknown> | null,
        validatedAt: d.validatedAt, cancelledAt: d.cancelledAt,
        lines: d.lines.map((l) => ({
          id: l.id, position: l.position, productId: l.productId, description: l.description, unit: l.unit,
          quantity: l.quantity.toString(), unitPriceHt: l.unitPriceHt.toFixed(2), discountPercent: l.discountPercent.toFixed(2),
          vatCode: l.vatCode, vatRate: l.vatRate.toFixed(2), vatExemptionReason: l.vatExemptionReason, lineHt: l.lineHt.toFixed(2), sourceLineId: l.sourceLineId,
        })),
        vatTotals: [...d.vatTotals]
          .sort((a, b) => order.indexOf(a.vatCode) - order.indexOf(b.vatCode))
          .map((v) => ({ vatCode: v.vatCode, vatRate: v.vatRate.toFixed(2), baseHt: v.baseHt.toFixed(2), vatAmount: v.vatAmount.toFixed(2) })),
        usesUnverifiedRate: unverified > 0,
      };
    },
  };

  const createDraft: ActionSpec<DraftInput, { id: string }> = {
    permission: perm(type, "create"),
    module: "sales",
    input: createDraftInput as unknown as z.ZodType<DraftInput>,
    handler: async ({ ctx, input, tx }) => {
      await assertCustomer(tx, input.customerId);
      const d = await tx.salesDocument.create({
        data: { tenantId: ctx.tenantId, type, status: "DRAFT", ...headerData(input), createdById: ctx.membershipId },
        select: { id: true },
      });
      // A document entered by hand has no origin: any line link sent by the browser is dropped.
      await writeLines(tx, ctx.tenantId, d.id, input.date, input.lines.map((l) => ({ ...l, sourceLineId: null })));
      await recordAudit(tx, ctx, { action: "sales.document.draft_created", entity: "sales_document", entityId: d.id, after: { type } });
      return { id: d.id };
    },
  };

  const updateDraft: ActionSpec<DraftInput & { id: string }, { id: string }> = {
    permission: perm(type, "update"),
    module: "sales",
    input: updateDraftInput as unknown as z.ZodType<DraftInput & { id: string }>,
    handler: async ({ ctx, input, tx }) => {
      const before = await loadDraftForUpdate(tx, type, input.id);
      // A derived document keeps its source's customer; its line links must point into that source (read through RLS).
      const customerId = before.sourceDocumentId ? before.customerId : input.customerId;
      await assertCustomer(tx, customerId);
      let sourceLineIds = new Set<string>();
      if (before.sourceDocumentId) {
        const src = await tx.salesDocumentLine.findMany({ where: { documentId: before.sourceDocumentId }, select: { id: true } });
        sourceLineIds = new Set(src.map((l) => l.id));
        if (input.lines.some((l) => l.sourceLineId && !sourceLineIds.has(l.sourceLineId))) {
          throw new ActionError("VALIDATION", "errors.source_line_invalid", { lines: ["errors.source_line_invalid"] });
        }
      }
      const lines = input.lines.map((l) => ({ ...l, sourceLineId: before.sourceDocumentId ? l.sourceLineId ?? null : null }));
      input = { ...input, customerId };
      await tx.salesDocumentVatTotal.deleteMany({ where: { documentId: input.id } });
      await tx.salesDocumentLine.deleteMany({ where: { documentId: input.id } });
      await tx.salesDocument.update({ where: { id: input.id }, data: headerData(input) });
      if (type === "CREDIT_NOTE") {
        // A credit note keeps the VAT rate of the invoice line it credits, whatever the referential says today.
        const ids = lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
        const src = ids.length ? await tx.salesDocumentLine.findMany({ where: { id: { in: ids } }, select: { id: true, vatRate: true } }) : [];
        const rate = new Map(src.map((l) => [l.id, l.vatRate.toFixed(2)]));
        await writeLines(tx, ctx.tenantId, input.id, input.date,
          lines.map((l) => ({ ...l, vatRate: l.sourceLineId ? rate.get(l.sourceLineId) : undefined })), { keepVatRates: true });
      } else {
        await writeLines(tx, ctx.tenantId, input.id, input.date, lines);
      }
      await recordAudit(tx, ctx, { action: "sales.document.draft_updated", entity: "sales_document", entityId: input.id, before: { customerId: before.customerId } });
      return { id: input.id };
    },
  };

  const deleteDraft: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
    permission: perm(type, "update"),
    module: "sales",
    input: idSchema,
    handler: async ({ ctx, input, tx }) => {
      await loadDraftForUpdate(tx, type, input.id);
      // Derived drafts point to this one only through their source link; a draft has no derived document.
      await tx.salesDocument.delete({ where: { id: input.id } });
      await recordAudit(tx, ctx, { action: "sales.document.draft_deleted", entity: "sales_document", entityId: input.id, before: { type } });
      return { id: input.id };
    },
  };

  // Choices for the editor, readable by whoever may create this document type (no catalog.costs: no purchase price).
  const options: ActionSpec<Record<string, never>, EditorOptions> = {
    permission: perm(type, "create"),
    module: "sales",
    input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
    handler: async ({ ctx, tx }) => {
      const customers = await tx.customer.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true, categoryId: true }, take: 5000 });
      const products = await tx.product.findMany({
        where: { active: true }, orderBy: { name: "asc" }, take: 5000,
        select: { id: true, reference: true, name: true, unit: true, salePriceHt: true, vatCode: true, categoryId: true },
      });
      const vatRates = (await getApplicableVatRates(tx, casablancaToday())).map((r) => ({ code: r.code, label: r.label, ratePercent: r.ratePercent, status: r.status }));
      const priceRules = can(ctx.permissions, "catalog.prices.view")
        ? (await tx.priceRule.findMany({ take: 5000 })).map((r) => ({ id: r.id, customerId: r.customerId, customerCategoryId: r.customerCategoryId, productId: r.productId, productCategoryId: r.productCategoryId, kind: r.kind, value: r.value.toFixed(2) }))
        : [];
      return { customers, products: products.map((p) => ({ ...p, salePriceHt: p.salePriceHt.toFixed(2) })), vatRates, priceRules };
    },
  };

  return { list, get, createDraft, updateDraft, deleteDraft, options };
}

export const salesSpecs = Object.fromEntries(SALES_DOC_TYPES.map((t) => [t, makeSpecs(t)])) as Record<SalesDocType, ReturnType<typeof makeSpecs>>;
export { perm as salesPermission };
