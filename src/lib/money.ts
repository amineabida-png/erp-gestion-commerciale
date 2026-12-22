import { z } from "zod";

/** Arabic-Indic and Eastern Arabic-Indic digits → 0-9; Arabic decimal separator and comma → "."; spaces removed. */
export function normalizeAmount(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/[٫,]/g, ".");
}

/**
 * MAD amount typed by a person ("12 500,50" → "12500.50"). Returns a normalised string,
 * safe for a Decimal column (never converted to a float).
 */
export const madAmountSchema = (maxIntDigits = 12) =>
  z
    .string()
    .transform(normalizeAmount)
    .pipe(z.string().regex(new RegExp(`^\\d{1,${maxIntDigits}}(\\.\\d{1,2})?$`), { message: "errors.amount_format" }));
