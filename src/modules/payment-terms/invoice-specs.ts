import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { dueDateFrom, termStart } from "./law";

// Loi 69-21 on a validated invoice (the database lets only these columns change on it, migration 20270102100000):
// - "in dispute before the court" suspends the fine (art. 78-3) and is listed apart in the declaration (art. 78-4);
// - for a public establishment, the date the service was verified starts the term (art. 78-2 al. 3).

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.date_format" }).transform((s) => new Date(`${s}T00:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()), { message: "errors.date_format" });
const disputeInput = z.object({ id: z.uuid(), inDispute: z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean()) });
type DisputeInput = z.output<typeof disputeInput>;

export const setSalesInvoiceDisputeSpec: ActionSpec<DisputeInput, { inDispute: boolean }> = {
  permission: "sales.invoices.update", module: "sales", input: disputeInput as unknown as z.ZodType<DisputeInput>,
  handler: async ({ ctx, input, tx }) => {
    const d = await tx.salesDocument.findUnique({ where: { id: input.id }, select: { type: true, status: true, inDispute: true } });
    if (!d || d.type !== "INVOICE") throw new ActionError("NOT_FOUND", "errors.notFound");
    if (d.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.document_not_validated");
    if (d.inDispute !== input.inDispute) {
      await tx.salesDocument.update({ where: { id: input.id }, data: { inDispute: input.inDispute } });
      await recordAudit(tx, ctx, { action: "sales.invoice.dispute", entity: "sales_document", entityId: input.id, before: { inDispute: d.inDispute }, after: { inDispute: input.inDispute } });
    }
    return { inDispute: input.inDispute };
  },
};

export const setPurchaseInvoiceDisputeSpec: ActionSpec<DisputeInput, { inDispute: boolean }> = {
  permission: "purchases.invoices.update", module: "purchases", input: disputeInput as unknown as z.ZodType<DisputeInput>,
  handler: async ({ ctx, input, tx }) => {
    const d = await tx.purchaseDocument.findUnique({ where: { id: input.id }, select: { type: true, status: true, inDispute: true } });
    if (!d || d.type !== "INVOICE") throw new ActionError("NOT_FOUND", "errors.notFound");
    if (d.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.document_not_validated");
    if (d.inDispute !== input.inDispute) {
      await tx.purchaseDocument.update({ where: { id: input.id }, data: { inDispute: input.inDispute } });
      await recordAudit(tx, ctx, { action: "purchases.invoice.dispute", entity: "purchase_document", entityId: input.id, before: { inDispute: d.inDispute }, after: { inDispute: input.inDispute } });
    }
    return { inDispute: input.inDispute };
  },
};

const verifiedInput = z.object({ id: z.uuid(), serviceVerifiedAt: ymd });
type VerifiedInput = z.output<typeof verifiedInput>;

/** Public establishment: records the verification of the service and moves the start of the term and the due date. */
export const setServiceVerifiedSpec: ActionSpec<VerifiedInput, { termStart: string; dueDate: string }> = {
  permission: "sales.invoices.update", module: "sales", input: verifiedInput as unknown as z.ZodType<VerifiedInput>,
  handler: async ({ ctx, input, tx }) => {
    const d = await tx.salesDocument.findUnique({
      where: { id: input.id }, select: { type: true, status: true, date: true, deliveryDate: true, serviceVerifiedAt: true, termStart: true, dueDate: true, customerSnapshot: true },
    });
    if (!d || d.type !== "INVOICE") throw new ActionError("NOT_FOUND", "errors.notFound");
    if (d.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.document_not_validated");
    // The customer's situation and term as frozen on the invoice at validation.
    const snap = (d.customerSnapshot ?? {}) as { isPublicEntity?: boolean; periodicBilling?: boolean; paymentTermDays?: number };
    if (!snap.isPublicEntity) throw new ActionError("CONFLICT", "errors.not_public_entity");
    // A service is verified once delivered: never before the delivery date when it is known.
    if (d.deliveryDate && input.serviceVerifiedAt.getTime() < d.deliveryDate.getTime()) {
      throw new ActionError("VALIDATION", "errors.validation", { serviceVerifiedAt: ["errors.service_verified_before"] });
    }
    const start = termStart({ invoiceDate: d.date, deliveryDate: d.deliveryDate, periodic: snap.periodicBilling, publicEntity: true, serviceVerifiedAt: input.serviceVerifiedAt });
    const due = dueDateFrom(start, snap.paymentTermDays ?? 0);
    await tx.salesDocument.update({ where: { id: input.id }, data: { serviceVerifiedAt: input.serviceVerifiedAt, termStart: start, dueDate: due } });
    const day = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);
    await recordAudit(tx, ctx, {
      action: "sales.invoice.service_verified", entity: "sales_document", entityId: input.id,
      before: { serviceVerifiedAt: day(d.serviceVerifiedAt), termStart: day(d.termStart), dueDate: day(d.dueDate) },
      after: { serviceVerifiedAt: day(input.serviceVerifiedAt), termStart: day(start), dueDate: day(due) },
    });
    return { termStart: day(start)!, dueDate: day(due)! };
  },
};
