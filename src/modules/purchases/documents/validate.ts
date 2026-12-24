import type { z } from "zod";
import { effectiveTermDays } from "@/modules/payment-terms/terms";
import { invoiceTerm } from "@/modules/payment-terms/due";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isUniqueViolation } from "@/platform/db/errors";
import type { Tx } from "@/platform/db/tenant";
import { getApplicableVatRates } from "@/platform/fiscal/rates";
import { nextNumber, SequenceNotFoundError } from "@/platform/sequences/sequences";
import { idSchema } from "@/modules/settings/shared";
import { z as zod } from "zod";
import { jsonList, entryLotSchema } from "@/modules/inventory/lots";

/** Validation input: delivery notes and goods receipts also take the warehouse and the lots (wave C). */
const validateInput = idSchema.extend({
  warehouseId: zod.preprocess((v) => (v === "" || v === null ? undefined : v), zod.uuid().optional()),
  lots: jsonList(entryLotSchema),
});
import { postPurchaseDocument } from "@/modules/accounting/posting";
import { stockBackForReceipt, stockInForReceipt } from "@/modules/inventory/stock";
import { purchasePermission } from "./specs";
import { checkPurchaseDerived } from "./transform";
import { PURCHASE_DOC_CONFIG, PURCHASE_DOC_TYPES, SUPPLIER_DOCS, type PurchaseDocType } from "./types";

async function lockDocument(tx: Tx, type: PurchaseDocType, id: string) {
  await tx.$queryRaw`SELECT id FROM purchase_document WHERE id = ${id}::uuid FOR UPDATE`;
  const doc = await tx.purchaseDocument.findUnique({ where: { id } });
  if (!doc || doc.type !== type) throw new ActionError("NOT_FOUND", "errors.notFound");
  const lines = await tx.purchaseDocumentLine.findMany({ where: { documentId: id }, select: { vatCode: true, vatRate: true } });
  const supplier = await tx.supplier.findUniqueOrThrow({ where: { id: doc.supplierId } });
  return { ...doc, lines, supplier };
}

async function fiscalYearFor(tx: Tx, date: Date) {
  const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: date }, endDate: { gte: date } }, select: { id: true, status: true } });
  if (!fy) throw new ActionError("CONFLICT", "errors.fiscal_year_missing");
  if (fy.status !== "OPEN") throw new ActionError("CONFLICT", "errors.fiscal_year_closed");
  return fy.id;
}

function makeWorkflow(type: PurchaseDocType) {
  const config = PURCHASE_DOC_CONFIG[type];

  const validate: ActionSpec<zod.output<typeof validateInput>, { number: string }> = {
    permission: purchasePermission(type, "validate"),
    module: "purchases",
    input: validateInput as unknown as zod.ZodType<zod.output<typeof validateInput>>,
    handler: async ({ ctx, input, tx }) => {
      const d = await lockDocument(tx, type, input.id);
      if (d.status !== "DRAFT") throw new ActionError("CONFLICT", "errors.already_validated");
      if (d.lines.length === 0) throw new ActionError("CONFLICT", "errors.empty_document");
      if (!d.supplier.active) throw new ActionError("CONFLICT", "errors.supplier_archived");
      if (type !== "CREDIT_NOTE") {
        const inForce = new Map((await getApplicableVatRates(tx, d.date)).map((r) => [r.code, r.ratePercent]));
        if (d.lines.some((l) => inForce.get(l.vatCode) !== l.vatRate.toFixed(2))) throw new ActionError("CONFLICT", "errors.vat_rate_not_applicable");
      }
      if (SUPPLIER_DOCS.includes(type)) {
        // The supplier's own invoice number identifies the purchase and keeps the same invoice from being recorded twice.
        if (!d.supplierReference?.trim()) throw new ActionError("CONFLICT", "errors.supplier_reference_required");
        const dup = await tx.purchaseDocument.findFirst({
          where: { id: { not: d.id }, type, status: "VALIDATED", supplierId: d.supplierId, supplierReference: { equals: d.supplierReference.trim(), mode: "insensitive" } },
          select: { id: true },
        });
        if (dup) throw new ActionError("CONFLICT", "errors.supplier_invoice_duplicate");
      }
      await checkPurchaseDerived(tx, d.id);

      const fiscalYearId = await fiscalYearFor(tx, d.date);
      let number: string;
      try {
        number = await nextNumber(tx, { docType: config.sequence, fiscalYearId, branchId: null, date: d.date });
      } catch (e) {
        if (e instanceof SequenceNotFoundError) throw new ActionError("CONFLICT", "errors.sequence_missing");
        throw e;
      }
      const s = d.supplier;
      // Loi 69-21, art. 78-2: start of the term (month of the receipt, periodic billing) and due date.
      const source = type === "INVOICE" && d.sourceDocumentId
        ? await tx.purchaseDocument.findUnique({ where: { id: d.sourceDocumentId }, select: { type: true, date: true } })
        : null;
      const term = type === "INVOICE"
        ? await invoiceTerm(tx, ctx.tenantId, { invoiceDate: d.date, deliveryDate: d.deliveryDate, sourceDeliveryDate: source?.type === "RECEIPT" ? source.date : null, party: s })
        : null;
      try {
        await tx.purchaseDocument.update({
          where: { id: d.id },
          data: {
            status: "VALIDATED", number, validatedAt: new Date(), validatedById: ctx.membershipId || null,
            dueDate: term?.dueDate ?? null, termStart: term?.termStart ?? null, ...(term ? { deliveryDate: term.deliveryDate } : {}),
            supplierReference: d.supplierReference?.trim() || null,
            supplierSnapshot: { code: s.code, name: s.name, tradeName: s.tradeName, ice: s.ice, ifNumber: s.ifNumber, rcNumber: s.rcNumber, rcCity: s.rcCity, address: s.address, city: s.city, bankName: s.bankName, rib: s.rib, paymentTermDays: term?.termDays ?? effectiveTermDays(s), periodicBilling: s.periodicBilling },
          },
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw new ActionError("CONFLICT", "errors.supplier_invoice_duplicate");
        throw e;
      }
      // Same transaction: a receipt never exists without its stock entry, an invoice without its purchase entry.
      if (type === "RECEIPT") await stockInForReceipt(tx, ctx, d.id, { warehouseId: input.warehouseId, lots: input.lots });
      if (SUPPLIER_DOCS.includes(type)) await postPurchaseDocument(tx, ctx.tenantId, d.id);
      await recordAudit(tx, ctx, { action: "purchases.document.validated", entity: "purchase_document", entityId: d.id, after: { type, number } });
      return { number };
    },
  };

  const cancel: ActionSpec<z.infer<typeof idSchema>, { id: string }> | undefined = config.cancellable ? {
    permission: purchasePermission(type, "cancel"),
    module: "purchases",
    input: idSchema,
    handler: async ({ ctx, input, tx }) => {
      const d = await lockDocument(tx, type, input.id);
      if (d.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.document_not_validated");
      // Followed by a validated document (an invoiced receipt): cancelling it would free its quantities again.
      const derived = await tx.purchaseDocument.count({ where: { sourceDocumentId: d.id, status: "VALIDATED" } });
      if (derived > 0) throw new ActionError("CONFLICT", "errors.document_has_derived");
      await tx.purchaseDocument.update({ where: { id: d.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      if (type === "RECEIPT") await stockBackForReceipt(tx, ctx, d.id);
      await recordAudit(tx, ctx, { action: "purchases.document.cancelled", entity: "purchase_document", entityId: d.id, before: { number: d.number } });
      return { id: d.id };
    },
  } : undefined;

  return { validate, cancel };
}

export const purchaseWorkflow = Object.fromEntries(PURCHASE_DOC_TYPES.map((t) => [t, makeWorkflow(t)])) as Record<PurchaseDocType, ReturnType<typeof makeWorkflow>>;
