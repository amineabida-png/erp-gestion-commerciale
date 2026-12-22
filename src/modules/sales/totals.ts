import Decimal from "decimal.js";

/**
 * Totals of a sales document, shared by the server (authoritative, recomputed on every save) and the editor
 * (live preview). Decimal arithmetic only, rounded to the cent half-up. VAT is computed PER RATE on the sum of
 * the rounded line amounts of that rate (registre réglementaire, décision d'implémentation), not line by line.
 */
export type TotalsLineInput = { quantity: string; unitPriceHt: string; discountPercent: string; vatCode: string; vatRate: string };
export type VatTotal = { vatCode: string; vatRate: string; baseHt: string; vatAmount: string };
export type Totals = { lines: { lineHt: string }[]; vat: VatTotal[]; totalHt: string; totalVat: string; totalTtc: string };

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const cents = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function lineAmountHt(l: Pick<TotalsLineInput, "quantity" | "unitPriceHt" | "discountPercent">): Decimal {
  const gross = new D(l.quantity).times(l.unitPriceHt);
  return cents(gross.times(new D(100).minus(l.discountPercent || "0")).dividedBy(100));
}

export function computeTotals(input: TotalsLineInput[]): Totals {
  const byRate = new Map<string, { vatRate: Decimal; base: Decimal }>();
  const lines = input.map((l) => {
    const ht = lineAmountHt(l);
    const entry = byRate.get(l.vatCode) ?? { vatRate: new D(l.vatRate), base: new D(0) };
    entry.base = entry.base.plus(ht);
    byRate.set(l.vatCode, entry);
    return { lineHt: ht.toFixed(2) };
  });
  let totalHt = new D(0);
  let totalVat = new D(0);
  const vat = [...byRate].map(([vatCode, { vatRate, base }]) => {
    const amount = cents(base.times(vatRate).dividedBy(100));
    totalHt = totalHt.plus(base);
    totalVat = totalVat.plus(amount);
    return { vatCode, vatRate: vatRate.toFixed(2), baseHt: base.toFixed(2), vatAmount: amount.toFixed(2) };
  });
  return { lines, vat, totalHt: totalHt.toFixed(2), totalVat: totalVat.toFixed(2), totalTtc: totalHt.plus(totalVat).toFixed(2) };
}
