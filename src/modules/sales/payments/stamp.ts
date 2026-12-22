import Decimal from "decimal.js";

/**
 * Stamp duty on a receipt paid in cash (CGI 2026 art. 252-I-B): amount × rate, rounded to the centime, half up.
 * The text sets no rounding rule; rounding half up to the centime is the builder's choice (registre réglementaire).
 */
export function cashStamp(amount: Decimal.Value, ratePercent: Decimal.Value): string {
  return new Decimal(amount).times(ratePercent).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Exceptions listed in art. 252-I-B, 2nd paragraph (stored on the company settings). */
export const CASH_STAMP_EXEMPTIONS = ["NON_TRADER", "NOT_RNR", "FUEL_RETAIL", "TOBACCO_RETAIL"] as const;
export type CashStampExemption = (typeof CASH_STAMP_EXEMPTIONS)[number];

/** CGI art. 193: a transaction of 20 000 DH or more between professionals must not be settled in cash. */
export const CASH_LIMIT_MAD = "20000";
