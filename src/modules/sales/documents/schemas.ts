import { z } from "zod";
import { madAmountSchema, normalizeAmount } from "@/lib/money";
import { UNITS } from "@/modules/catalog/units";
import { MAX_LINES, PAYMENT_MODES } from "./types";

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToUndefined, schema.optional());
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.date_format" }).transform((s) => new Date(`${s}T00:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()), { message: "errors.date_format" });

/** Quantity typed by a person ("1,5", "١٫٥"): strictly positive, at most 3 decimals. */
export const quantitySchema = z.string().transform(normalizeAmount)
  .pipe(z.string().regex(/^\d{1,9}(\.\d{1,3})?$/, { message: "errors.quantity_format" }))
  .refine((s) => Number(s) > 0, { message: "errors.quantity_positive" });

export const percentSchema = z.preprocess((v) => (v === undefined || (typeof v === "string" && v.trim() === "") ? "0" : v),
  z.string().transform(normalizeAmount).pipe(z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, { message: "errors.percent_format" }))
    .refine((s) => Number(s) <= 100, { message: "errors.percent_format" }));

export const lineSchema = z.object({
  productId: opt(z.uuid()),
  description: z.string().trim().min(1, { message: "errors.required" }).max(500),
  unit: z.enum(UNITS, { message: "errors.required" }),
  quantity: quantitySchema,
  unitPriceHt: madAmountSchema(12),
  discountPercent: percentSchema,
  vatCode: z.string().trim().min(1, { message: "errors.vat_code_invalid" }).max(40),
  vatExemptionReason: opt(z.string().trim().max(200)),
  /** Line of the source document this line comes from (transformations); checked again at validation. */
  sourceLineId: opt(z.uuid()),
});

export const draftFields = {
  customerId: z.uuid({ message: "errors.required" }),
  date: dateSchema,
  validUntil: opt(dateSchema),
  /** Invoice: date of delivery or of the service (loi 69-21, art. 78-2 al. 4); default: date of the delivery note. */
  deliveryDate: opt(dateSchema),
  paymentMode: opt(z.enum(PAYMENT_MODES)),
  notes: opt(z.string().trim().max(2000)),
  lines: z.array(lineSchema).max(MAX_LINES, { message: "errors.too_many_lines" }),
};

export const createDraftInput = z.object(draftFields);
export const updateDraftInput = z.object({ id: z.uuid(), ...draftFields });
export type DraftInput = z.output<typeof createDraftInput>;
export type LineInput = z.output<typeof lineSchema>;

export const listInput = z.object({
  q: opt(z.string().trim().max(100)),
  status: opt(z.enum(["DRAFT", "VALIDATED", "CANCELLED"])),
  customerId: opt(z.uuid()),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
});
