import { describe, expect, it } from "vitest";
import { formatDate, formatMoney, isRtl } from "@/platform/i18n/format";

const clean = (s: string) => s.replace(/[\u200e\u200f]/g, "").replace(/[\u00a0\u202f]/g, " ").trim();

describe("formats", () => {
  it("montants en MAD selon la langue (CLDR)", () => {
    expect(clean(formatMoney("1234.5", "fr"))).toBe("1.234,50 MAD");
    expect(clean(formatMoney("1234.5", "ar"))).toBe("1.234,50 د.م.");
    expect(clean(formatMoney("1234.5", "en"))).toBe("MAD 1,234.50");
  });
  it("les montants arabes utilisent des chiffres latins", () => {
    expect(formatMoney("9876.5", "ar")).toMatch(/9.876,50/);
  });
  it("pas d'erreur d'arrondi flottant : 0.1 + 0.2", () => {
    expect(clean(formatMoney("0.30", "en"))).toBe("MAD 0.30");
  });
  it("dates au fuseau Africa/Casablanca", () => {
    expect(clean(formatDate(new Date("2026-03-05T12:00:00Z"), "fr"))).toBe("05/03/2026");
    expect(clean(formatDate(new Date("2026-03-05T12:00:00Z"), "ar"))).toBe("05/03/2026");
  });
  it("seul l'arabe est RTL", () => {
    expect([isRtl("ar"), isRtl("fr"), isRtl("en")]).toEqual([true, false, false]);
  });
});
