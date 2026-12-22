import { Prisma } from "@/generated/prisma/client";

const cents = (d: Prisma.Decimal) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** One line per invoice: VAT on the HT total, commercial rounding to the cent (spec §10 bis). */
export function computeInvoiceAmounts(priceHt: Prisma.Decimal, vatRatePercent: Prisma.Decimal) {
  const amountHt = cents(priceHt);
  const vatAmount = cents(amountHt.mul(vatRatePercent).div(100));
  return { amountHt, vatAmount, amountTtc: amountHt.add(vatAmount) };
}

/** Calendar month on a UTC-midnight date (dates are Casablanca calendar days); clamps to the month's last day. */
export function addOneMonth(d: Date): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
}
