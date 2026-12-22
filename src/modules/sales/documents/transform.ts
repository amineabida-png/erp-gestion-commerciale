import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { casablancaToday } from "@/platform/fiscal/rates";
import { can } from "@/platform/permissions/can";
import { quantitySchema } from "./schemas";
import { assertCustomer, salesPermission, writeLines } from "./specs";
import { SALES_DOC_TYPES, type SalesDocType } from "./types";
import { loadSource, remainingQuantities, toSourceLines, TRANSFORMS } from "./constraints";

export { TRANSFORMS, remainingQuantities };

const transformInput = z.object({
  sourceId: z.uuid(),
  lines: z.array(z.object({ sourceLineId: z.uuid(), quantity: quantitySchema })).max(200).optional(),
});
type TransformInput = z.output<typeof transformInput>;

function makeTransform(target: SalesDocType): ActionSpec<TransformInput, { id: string }> {
  return {
    permission: salesPermission(target, "create"),
    module: "sales",
    input: transformInput as unknown as z.ZodType<TransformInput>,
    handler: async ({ ctx, input, tx }) => {
      const source = await loadSource(tx, input.sourceId);
      if (!source || !can(ctx.permissions, salesPermission(source.type, "view"))) throw new ActionError("NOT_FOUND", "errors.notFound");
      if (!TRANSFORMS[source.type].includes(target)) throw new ActionError("VALIDATION", "errors.transform_not_allowed");
      if (source.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.source_not_validated");
      await assertCustomer(tx, source.customerId);

      const remaining = await remainingQuantities(tx, source.type, toSourceLines(source.lines), target);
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
      const d = await tx.salesDocument.create({
        data: { tenantId: ctx.tenantId, type: target, status: "DRAFT", customerId: source.customerId, date, paymentMode: source.paymentMode, sourceDocumentId: source.id, createdById: ctx.membershipId },
        select: { id: true },
      });
      const byId = new Map(source.lines.map((l) => [l.id, l]));
      await writeLines(tx, ctx.tenantId, d.id, date, wanted.map((w) => {
        const s = byId.get(w.sourceLineId)!;
        return {
          productId: s.productId ?? undefined, description: s.description, unit: s.unit as never, quantity: w.quantity.toString(),
          unitPriceHt: s.unitPriceHt.toFixed(2), discountPercent: s.discountPercent.toFixed(2), vatCode: s.vatCode,
          vatExemptionReason: s.vatExemptionReason ?? undefined, sourceLineId: s.id, vatRate: s.vatRate.toFixed(2),
        };
      }), { keepVatRates: target === "CREDIT_NOTE" });
      await recordAudit(tx, ctx, { action: "sales.document.transformed", entity: "sales_document", entityId: d.id, after: { from: source.id, type: target } });
      return { id: d.id };
    },
  };
}

export const salesTransform = Object.fromEntries(SALES_DOC_TYPES.filter((t) => t !== "QUOTE").map((t) => [t, makeTransform(t)])) as Record<Exclude<SalesDocType, "QUOTE">, ActionSpec<TransformInput, { id: string }>>;
