import { z } from "zod";
import { madAmountSchema } from "@/lib/money";
import { UNITS } from "@/modules/catalog/units";
import { percentSchema, quantitySchema } from "@/modules/sales/documents/schemas";
import { MAX_LINES, PAYMENT_MODES } from "@/modules/sales/documents/types";

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToUndefined, schema.optional());
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.date_format" }).transform((s) => new Date(`${s}T00:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()), { message: "errors.date_format" });

export const purchaseLineSchema = z.object({
  productId: opt(z.uuid()),
  description: z.string().trim().min(1, { message: "errors.required" }).max(500),
  unit: z.enum(UNITS, { message: "errors.required" }),
  quantity: quantitySchema,
  unitPriceHt: madAmountSchema(12),
  discountPercent: percentSchema,
  vatCode: z.string().trim().min(1, { message: "errors.vat_code_invalid" }).max(40),
  sourceLineId: opt(z.uuid()),
});

const draftFields = {
  supplierId: z.uuid({ message: "errors.required" }),
  date: dateSchema,
  supplierReference: opt(z.string().trim().max(60)),
  /** Invoice: date of delivery or of the service (loi 69-21, art. 78-2 al. 4); default: date of the receipt. */
  deliveryDate: opt(dateSchema),
  paymentMode: opt(z.enum(PAYMENT_MODES)),
  notes: opt(z.string().trim().max(2000)),
  lines: z.array(purchaseLineSchema).max(MAX_LINES, { message: "errors.too_many_lines" }),
};
export const createPurchaseDraftInput = z.object(draftFields);
export const updatePurchaseDraftInput = z.object({ id: z.uuid(), ...draftFields });
export type PurchaseDraftInput = z.output<typeof createPurchaseDraftInput>;
export type PurchaseLineInput = z.output<typeof purchaseLineSchema>;

export const purchaseListInput = z.object({
  q: opt(z.string().trim().max(100)),
  status: opt(z.enum(["DRAFT", "VALIDATED", "CANCELLED"])),
  supplierId: opt(z.uuid()),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
});
