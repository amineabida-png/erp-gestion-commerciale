import { describe, expect, it } from "vitest";
import { FISCAL_SEED } from "../../prisma/fiscal-seed-data";

describe("seed du référentiel fiscal", () => {
  it("toutes les règles sont UNVERIFIED et citent une source", () => {
    const all = [...FISCAL_SEED.vat, ...FISCAL_SEED.stamp, ...FISCAL_SEED.mentions];
    expect(all.length).toBeGreaterThan(0);
    for (const r of all) {
      expect(r.status).toBe("UNVERIFIED");
      expect(r.sourceRef).toBeTruthy();
      expect(r.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it("TVA : 20 %, 10 % et exonéré 0 % seulement — aucun 7 % ni 14 % avant vérification", () => {
    const rates = FISCAL_SEED.vat.map((r) => Number(r.ratePercent)).sort((a, b) => a - b);
    expect(rates).toEqual([0, 10, 20]);
  });

  it("timbre 0,25 % sur les paiements en espèces", () => {
    expect(FISCAL_SEED.stamp).toEqual([expect.objectContaining({ ratePercent: "0.25", appliesTo: "CASH_PAYMENT" })]);
  });

  it("mentions de l'art. 145 : ICE, IF, RC, TP du vendeur et ICE du client en B2B", () => {
    const keys = FISCAL_SEED.mentions.map((m) => m.key);
    expect(keys).toEqual(expect.arrayContaining(["seller_ice", "seller_if", "seller_rc", "seller_tp", "buyer_ice", "invoice_number", "vat_by_rate"]));
  });
});
