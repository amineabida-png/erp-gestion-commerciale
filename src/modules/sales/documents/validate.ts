import { sellerSnapshot } from "./seller";
import { invoiceTerm } from "@/modules/payment-terms/due";
import { effectiveTermDays } from "@/modules/payment-terms/terms";
import type { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { getApplicableVatRates } from "@/platform/fiscal/rates";
import { nextNumber, SequenceNotFoundError } from "@/platform/sequences/sequences";
import { idSchema } from "@/modules/settings/shared";
import { z as zod } from "zod";
import { jsonList, exitLotSchema } from "@/modules/inventory/lots";

/** Validation input: delivery notes and goods receipts also take the warehouse and the lots (wave C). */
const validateInput = idSchema.extend({
  warehouseId: zod.preprocess((v) => (v === "" || v === null ? undefined : v), zod.uuid().optional()),
  lots: jsonList(exitLotSchema),
});
import { salesPermission } from "./specs";
import { checkDerivedConstraints } from "./constraints";
import { CASH_MODES, SALES_DOC_CONFIG, SALES_DOC_TYPES, cashModeAllowed, type SalesDocType } from "./types";
import { postSalesDocument } from "@/modules/accounting/posting";
import { stockBackForDelivery, stockOutForDelivery } from "@/modules/inventory/stock";

const LEGAL_TYPES: readonly SalesDocType[] = ["INVOICE", "CREDIT_NOTE"];


async function lockDocument(tx: Tx, type: SalesDocType, id: string) {
  // Row lock first: two validations of the same draft queue here, the second then sees VALIDATED.
  await tx.$queryRaw`SELECT id FROM sales_document WHERE id = ${id}::uuid FOR UPDATE`;
  // Sequential reads on the transaction's single connection.
  const doc = await tx.salesDocument.findUnique({ where: { id } });
  if (!doc || doc.type !== type) throw new ActionError("NOT_FOUND", "errors.notFound");
  const lines = await tx.salesDocumentLine.findMany({ where: { documentId: id }, select: { vatCode: true, vatRate: true, vatExemptionReason: true } });
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: doc.customerId } });
  return { ...doc, lines, customer };
}

async function fiscalYearFor(tx: Tx, date: Date) {
  const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: date }, endDate: { gte: date } }, select: { id: true, status: true } });
  if (!fy) throw new ActionError("CONFLICT", "errors.fiscal_year_missing");
  if (fy.status !== "OPEN") throw new ActionError("CONFLICT", "errors.fiscal_year_closed");
  return fy.id;
}

function makeWorkflow(type: SalesDocType) {
  const config = SALES_DOC_CONFIG[type];

  const validate: ActionSpec<zod.output<typeof validateInput>, { number: string }> = {
    permission: salesPermission(type, "validate"),
    module: "sales",
    input: validateInput as unknown as zod.ZodType<zod.output<typeof validateInput>>,
    handler: async ({ ctx, input, tx }) => {
      const d = await lockDocument(tx, type, input.id);
      if (d.status !== "DRAFT") throw new ActionError("CONFLICT", "errors.already_validated");
      if (d.lines.length === 0) throw new ActionError("CONFLICT", "errors.empty_document");
      if (!d.customer.active) throw new ActionError("CONFLICT", "errors.customer_archived");

      // Rates are re-checked on the document date: a rule withdrawn since the draft is never applied silently.
      // A credit note keeps its invoice's rates (validated in its own checks).
      if (type !== "CREDIT_NOTE") {
        const inForce = new Map((await getApplicableVatRates(tx, d.date)).map((r) => [r.code, r.ratePercent]));
        if (d.lines.some((l) => inForce.get(l.vatCode) !== l.vatRate.toFixed(2))) throw new ActionError("CONFLICT", "errors.vat_rate_not_applicable");
      }

      if (d.paymentMode && CASH_MODES.includes(d.paymentMode) && !cashModeAllowed(d.totalTtc.toString())) throw new ActionError("CONFLICT", "errors.cash_mode_over_limit");

      const profile = await tx.companyProfile.findUnique({ where: { tenantId: ctx.tenantId } });
      if (LEGAL_TYPES.includes(type)) {
        // CGI art. 145-III (1°, 2°, 4°, 6°) and 145-VIII.
        if (!profile?.legalName || !profile.ice || !profile.ifNumber || !profile.tpNumber) throw new ActionError("CONFLICT", "errors.seller_profile_incomplete");
        if (d.customer.kind === "COMPANY" && !d.customer.ice) throw new ActionError("CONFLICT", "errors.customer_ice_required");
        if (!d.customer.billingAddress?.trim()) throw new ActionError("CONFLICT", "errors.customer_address_required"); // 4°
        if (type === "INVOICE" && !d.paymentMode) throw new ActionError("CONFLICT", "errors.payment_mode_required"); // 7°
        if (d.lines.some((l) => l.vatRate.isZero() && !l.vatExemptionReason)) throw new ActionError("CONFLICT", "errors.exemption_reason_required");
      }
      // Partial transformations and credit notes: remaining quantities and invoice prices (constraints.ts).
      await checkDerivedConstraints(tx, d.id);

      const fiscalYearId = await fiscalYearFor(tx, d.date);
      let number: string;
      try {
        number = await nextNumber(tx, { docType: config.sequence, fiscalYearId, branchId: null, date: d.date });
      } catch (e) {
        if (e instanceof SequenceNotFoundError) throw new ActionError("CONFLICT", "errors.sequence_missing");
        throw e;
      }
      const c = d.customer;
      // Loi 69-21, art. 78-2: start of the term (delivery month, periodic billing, public establishment) and due date.
      const source = type === "INVOICE" && d.sourceDocumentId
        ? await tx.salesDocument.findUnique({ where: { id: d.sourceDocumentId }, select: { type: true, date: true } })
        : null;
      const term = type === "INVOICE"
        ? await invoiceTerm(tx, ctx.tenantId, { invoiceDate: d.date, deliveryDate: d.deliveryDate, sourceDeliveryDate: source?.type === "DELIVERY" ? source.date : null, party: c })
        : null;
      await tx.salesDocument.update({
        where: { id: d.id },
        data: {
          status: "VALIDATED", number, validatedAt: new Date(), validatedById: ctx.membershipId,
          dueDate: term?.dueDate ?? null, termStart: term?.termStart ?? null, ...(term ? { deliveryDate: term.deliveryDate } : {}),
          // Commercial of the invoice or credit note: the customer's, frozen (commissions, wave C).
          salesRepId: LEGAL_TYPES.includes(type) ? c.salesRepId : null,
          customerSnapshot: {
            code: c.code, kind: c.kind, name: c.name, tradeName: c.tradeName, ice: c.ice, ifNumber: c.ifNumber, rcNumber: c.rcNumber, rcCity: c.rcCity,
            billingAddress: c.billingAddress, billingCity: c.billingCity, deliveryAddress: c.deliveryAddress, deliveryCity: c.deliveryCity,
            // Term actually applied (ceiling of the company included) and the customer's situation under the law, frozen.
            paymentTermDays: term?.termDays ?? effectiveTermDays(c), periodicBilling: c.periodicBilling, isPublicEntity: c.isPublicEntity,
          },
          sellerSnapshot: (await sellerSnapshot(tx, ctx.tenantId)) ?? undefined,
        },
      });
      // Generated in the same transaction: a document never exists without its entry or its stock exit.
      if (type === "INVOICE" || type === "CREDIT_NOTE") await postSalesDocument(tx, ctx.tenantId, d.id);
      if (type === "DELIVERY") await stockOutForDelivery(tx, ctx, d.id, { warehouseId: input.warehouseId, lots: input.lots });
      await recordAudit(tx, ctx, { action: "sales.document.validated", entity: "sales_document", entityId: d.id, after: { type, number } });
      return { number };
    },
  };

  const cancel: ActionSpec<z.infer<typeof idSchema>, { id: string }> | undefined = config.cancellable ? {
    permission: salesPermission(type, "cancel"),
    module: "sales",
    input: idSchema,
    handler: async ({ ctx, input, tx }) => {
      const d = await lockDocument(tx, type, input.id);
      if (d.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.document_not_validated");
      // A document already followed by a validated one stays: cancelling it would free its quantities again
      // (an invoiced delivery note would let its order be invoiced twice).
      const derived = await tx.salesDocument.count({ where: { sourceDocumentId: d.id, status: "VALIDATED" } });
      if (derived > 0) throw new ActionError("CONFLICT", "errors.document_has_derived");
      await tx.salesDocument.update({ where: { id: d.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      if (type === "DELIVERY") await stockBackForDelivery(tx, ctx, d.id);
      await recordAudit(tx, ctx, { action: "sales.document.cancelled", entity: "sales_document", entityId: d.id, before: { number: d.number } });
      return { id: d.id };
    },
  } : undefined;

  return { validate, cancel };
}

export const salesWorkflow = Object.fromEntries(SALES_DOC_TYPES.map((t) => [t, makeWorkflow(t)])) as Record<SalesDocType, ReturnType<typeof makeWorkflow>>;
