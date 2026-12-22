import { describe, expect, it } from "vitest";
import { computeTotals, type TotalsLineInput } from "@/modules/sales/totals";

const line = (quantity: string, unitPriceHt: string, vatRate = "20", discountPercent = "0", vatCode = `VAT_${vatRate}`): TotalsLineInput =>
  ({ quantity, unitPriceHt, discountPercent, vatCode, vatRate });

describe("totaux des documents de vente", () => {
  it("3 × 100,00 à 20 % → HT 300,00, TVA 60,00, TTC 360,00", () => {
    const t = computeTotals([line("3", "100.00")]);
    expect(t).toMatchObject({ totalHt: "300.00", totalVat: "60.00", totalTtc: "360.00" });
    expect(t.lines[0].lineHt).toBe("300.00");
    expect(t.vat).toEqual([{ vatCode: "VAT_20", vatRate: "20.00", baseHt: "300.00", vatAmount: "60.00" }]);
  });

  it("quantité décimale et remise : 1,5 × 33,33 avec 10 % de remise = 44,9955 → 45,00 (demi vers le haut)", () => {
    expect(computeTotals([line("1.5", "33.33", "20", "10")]).lines[0].lineHt).toBe("45.00");
    expect(computeTotals([line("1.5", "33.32", "20", "10")]).lines[0].lineHt).toBe("44.98");
    expect(computeTotals([line("1", "0.125")]).lines[0].lineHt).toBe("0.13");
  });

  it("la TVA se calcule par taux sur le total HT de ce taux, pas ligne par ligne", () => {
    // Lignes de 0,13 HT chacune : 0,26 × 20 % = 0,052 → 0,05 (ligne par ligne : 0,03 + 0,03 = 0,06).
    const t = computeTotals([line("1", "0.125"), line("1", "0.125")]);
    expect(t.vat[0]).toMatchObject({ baseHt: "0.26", vatAmount: "0.05" });
    expect(t.totalTtc).toBe("0.31");
  });

  it("20 %, 10 % et exonéré : un total par taux, dans l'ordre du premier usage ; exonéré à 0,00", () => {
    const t = computeTotals([line("2", "50", "20"), line("1", "200", "0", "0", "VAT_EXEMPT"), line("4", "25", "10"), line("1", "10", "20")]);
    expect(t.vat).toEqual([
      { vatCode: "VAT_20", vatRate: "20.00", baseHt: "110.00", vatAmount: "22.00" },
      { vatCode: "VAT_EXEMPT", vatRate: "0.00", baseHt: "200.00", vatAmount: "0.00" },
      { vatCode: "VAT_10", vatRate: "10.00", baseHt: "100.00", vatAmount: "10.00" },
    ]);
    expect(t).toMatchObject({ totalHt: "410.00", totalVat: "32.00", totalTtc: "442.00" });
  });

  it("remise de 100 %, ligne à 0 MAD et document vide → zéros", () => {
    expect(computeTotals([line("5", "99.99", "20", "100")])).toMatchObject({ totalHt: "0.00", totalVat: "0.00", totalTtc: "0.00" });
    expect(computeTotals([line("1", "0")]).totalTtc).toBe("0.00");
    expect(computeTotals([])).toEqual({ lines: [], vat: [], totalHt: "0.00", totalVat: "0.00", totalTtc: "0.00" });
  });

  it("propriété (200 documents aléatoires) : HT = Σ lignes, TVA = Σ taux, TTC = HT + TVA", () => {
    let seed = 42;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let i = 0; i < 200; i++) {
      const lines = Array.from({ length: 1 + Math.floor(rnd() * 12) }, () =>
        line((rnd() * 100).toFixed(3), (rnd() * 10000).toFixed(2), ["20", "10", "0"][Math.floor(rnd() * 3)], (rnd() * 30).toFixed(2)));
      const t = computeTotals(lines);
      const cents = (s: string) => Math.round(Number(s) * 100);
      expect(cents(t.totalHt)).toBe(t.lines.reduce((a, l) => a + cents(l.lineHt), 0));
      expect(cents(t.totalVat)).toBe(t.vat.reduce((a, v) => a + cents(v.vatAmount), 0));
      expect(cents(t.totalTtc)).toBe(cents(t.totalHt) + cents(t.totalVat));
      expect(t.vat.reduce((a, v) => a + cents(v.baseHt), 0)).toBe(cents(t.totalHt));
    }
  });
});
