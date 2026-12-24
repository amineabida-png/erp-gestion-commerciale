import Decimal from "decimal.js";

// Loi n° 69-21 (dahir n° 1-23-40 du 25/05/2023), Bulletin officiel n° 7204 du 15/06/2023, pages 5158 à 5162 :
// Code de commerce, articles 78-1 à 78-10, et dispositions transitoires (article 2 de la loi). Texte lu le 24/12/2026.
// Pure functions on calendar dates (UTC midnight, like @db.Date columns).

export const LEGAL_MAX_CONVENTION_DAYS = 120;
export const SECTOR_DECREE_MAX_DAYS = 180;
/** Art. 78-3: added per month or fraction of month after the first month of delay. */
export const FINE_MONTHLY_PERCENT = "0.85";

const DAY = 86_400_000;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
export const endOfMonth = (x: Date) => utc(x.getUTCFullYear(), x.getUTCMonth() + 1, 0);
export const firstOfNextMonth = (x: Date) => utc(x.getUTCFullYear(), x.getUTCMonth() + 1, 1);
export const addDays = (x: Date, n: number) => new Date(x.getTime() + n * DAY);
/** Same day n months later, clamped to the last day of a shorter month (31/01 + 1 month = 28/02). */
export function addMonths(x: Date, n: number): Date {
  const last = utc(x.getUTCFullYear(), x.getUTCMonth() + n + 1, 0).getUTCDate();
  return utc(x.getUTCFullYear(), x.getUTCMonth() + n, Math.min(x.getUTCDate(), last));
}

export type TermStartInput = {
  invoiceDate: Date;
  /** Date of delivery of the goods, of the works or of the service (null when unknown). */
  deliveryDate: Date | null;
  /** Periodic transactions of one month at most agreed between the parties (al. 5). */
  periodic?: boolean;
  /** Debtor is a public establishment (al. 3): the term runs from the verification of the service. */
  publicEntity?: boolean;
  serviceVerifiedAt?: Date | null;
};

/**
 * Art. 78-2: the term runs from the date the invoice is issued (al. 1 and 2). For a public establishment, from the
 * verification of the service once it is recorded (al. 3; until then the invoice date is used, as a provisional
 * start). An invoice issued after the last day of the month of the delivery makes the term run from the end of that
 * month (al. 4). Periodic transactions of one month at most: from the first day of the following month (al. 5).
 */
export function termStart(i: TermStartInput): Date {
  if (i.publicEntity && i.serviceVerifiedAt) return i.serviceVerifiedAt;
  if (i.periodic) return firstOfNextMonth(i.deliveryDate ?? i.invoiceDate);
  if (i.deliveryDate) {
    const limit = endOfMonth(i.deliveryDate);
    if (i.invoiceDate.getTime() > limit.getTime()) return limit;
  }
  return i.invoiceDate;
}

export const dueDateFrom = (start: Date, days: number) => addDays(start, days);

/** Highest term a convention may set: 120 days, or the term of a sector decree (180 days at most, al. 6). */
export function maxConventionDays(sectorMaxDays: number | null | undefined): number {
  if (!sectorMaxDays || sectorMaxDays <= LEGAL_MAX_CONVENTION_DAYS) return LEGAL_MAX_CONVENTION_DAYS;
  return Math.min(sectorMaxDays, SECTOR_DECREE_MAX_DAYS);
}

/** Annual turnover excluding VAT, by the brackets of the text. EXEMPT: 2 000 000 DH or less (art. 78-1, last al.). */
export type Bracket = "EXEMPT" | "T2_10" | "T10_50" | "T50_200" | "T200_500" | "T500";
export const BRACKETS: readonly Bracket[] = ["EXEMPT", "T2_10", "T10_50", "T50_200", "T200_500", "T500"];
const M = (n: number) => new Decimal(n).times(1_000_000);

export function bracketOf(turnoverHt: string | null | undefined): Bracket | null {
  if (turnoverHt === null || turnoverHt === undefined || turnoverHt === "") return null;
  const t = new Decimal(turnoverHt);
  if (t.lte(M(2))) return "EXEMPT";
  if (t.lte(M(10))) return "T2_10";
  if (t.lte(M(50))) return "T10_50";
  if (t.lte(M(200))) return "T50_200";
  if (t.lte(M(500))) return "T200_500";
  return "T500";
}

/** Art. 78-4: the detailed statement is certified by the statutory auditor from 50 000 000 DH, otherwise by a chartered or approved accountant. */
export const certifierOf = (turnoverHt: string): "AUDITOR" | "ACCOUNTANT" => (new Decimal(turnoverHt).gte(M(50)) ? "AUDITOR" : "ACCOUNTANT");

/** Art. 78-6: sanction for a missing or late declaration, or an unpaid or late fine. */
export function lateSanction(b: Bracket): number {
  return { EXEMPT: 0, T2_10: 5000, T10_50: 12500, T50_200: 50000, T200_500: 125000, T500: 250000 }[b];
}
/** Art. 78-6: per missing or contradictory invoice in an incomplete declaration. */
export const INCOMPLETE_INVOICE_SANCTION = 5000;

/** Transitional provisions: first invoice date subject to the fine and the declaration, by bracket. */
const FINE_FROM: Record<Exclude<Bracket, "EXEMPT">, Date> = {
  T50_200: utc(2023, 6, 1), T200_500: utc(2023, 6, 1), T500: utc(2023, 6, 1), // 1st of the month after publication (BO of 15/06/2023)
  T10_50: utc(2024, 0, 1),
  T2_10: utc(2025, 0, 1),
};
const SMALL_INVOICE_UNTIL = utc(2025, 0, 1);

/** Whether the fine of art. 78-3 applies to an invoice, for the debtor's bracket. */
export function fineApplies(i: { bracket: Bracket | null; invoiceDate: Date; totalTtc: string }): boolean {
  if (!i.bracket || i.bracket === "EXEMPT") return false;
  if (i.invoiceDate.getTime() < FINE_FROM[i.bracket].getTime()) return false;
  // No fine on invoices issued before 01/01/2025 of 10 000 DH incl. VAT or less.
  if (i.invoiceDate.getTime() < SMALL_INVOICE_UNTIL.getTime() && new Decimal(i.totalTtc).lte(10000)) return false;
  return true;
}

/** Months of delay: every month started after the due date counts (art. 78-3: "per month or fraction of month"). */
export function monthsLate(due: Date, paidOn: Date): number {
  if (paidOn.getTime() <= due.getTime()) return 0;
  let m = 1;
  while (addMonths(due, m).getTime() < paidOn.getTime()) m++;
  return m;
}

/** Date whose Bank Al-Maghrib policy rate applies: the close of the first month of delay. */
export const fineRateDate = (due: Date) => addMonths(due, 1);

/** Art. 78-3: policy rate for the first month, plus 0.85 % per additional month or fraction, on the amount incl. VAT. */
export function fineFor(i: { amount: string; months: number; bamRatePercent: string }): { ratePercent: string; amount: string } {
  if (i.months <= 0) return { ratePercent: "0.00", amount: "0.00" };
  const rate = new Decimal(i.bamRatePercent).plus(new Decimal(FINE_MONTHLY_PERCENT).times(i.months - 1));
  return { ratePercent: rate.toFixed(2), amount: new Decimal(i.amount).times(rate).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2) };
}

export function quarterOf(x: Date): { year: number; quarter: 1 | 2 | 3 | 4 } {
  return { year: x.getUTCFullYear(), quarter: (Math.floor(x.getUTCMonth() / 3) + 1) as 1 | 2 | 3 | 4 };
}
export const quarterStart = (year: number, q: number) => utc(year, (q - 1) * 3, 1);
export const quarterEnd = (year: number, q: number) => utc(year, q * 3, 0);
/** Art. 78-4: before the end of the month following each quarter. */
export const declarationDeadline = (year: number, q: number) => utc(year, q * 3 + 1, 0);
