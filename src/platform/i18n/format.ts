import Decimal from "decimal.js";
import { isRtl, type Locale } from "./config";

export { isRtl };

const INTL_LOCALE: Record<Locale, string> = {
  fr: "fr-MA",
  // Latin digits in Arabic, as used on Moroccan commercial documents.
  ar: "ar-MA-u-nu-latn",
  en: "en-MA",
};

export const TIMEZONE = "Africa/Casablanca";

/** Formats an exact decimal amount (string/Decimal, never float maths) in MAD. */
export function formatMoney(value: Decimal.Value, locale: Locale, currency = "MAD"): string {
  const amount = new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return new Intl.NumberFormat(INTL_LOCALE[locale], { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
    // Intl takes a numeric string to avoid float conversion of the decimal value.
    .format(amount.toFixed(2) as unknown as number);
}

export function formatDate(d: Date, locale: Locale, tz = TIMEZONE): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { day: "2-digit", month: "2-digit", year: "numeric", timeZone: tz }).format(d);
}

/** Date and time in Casablanca (cash session opening and closing). */
export function formatDateTime(d: Date, locale: Locale, tz = TIMEZONE): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: tz }).format(d);
}

/** Formats an exact decimal number with a fixed number of decimals (decimal comma in French). */
export function formatNumber(value: Decimal.Value, locale: Locale, decimals = 0): string {
  const n = new Decimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  return new Intl.NumberFormat(INTL_LOCALE[locale], { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n.toFixed(decimals) as unknown as number);
}

/** "décembre 2026" for a YYYY-MM month. */
export function formatMonth(month: string, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}
