import { describe, expect, it } from "vitest";
import { formatNumber, validateFormat, DEFAULT_SEQUENCE_FORMATS } from "@/platform/sequences/format";

describe("formatNumber", () => {
  it("remplace agence, année et séquence", () => {
    expect(formatNumber("FA-{BRANCH}-{YYYY}-{SEQ:5}", { seq: 42, date: new Date("2026-03-01T10:00:00Z"), branchCode: "CAS" }))
      .toBe("FA-CAS-2026-00042");
  });
  it("gère {YY} et {MM}", () => {
    expect(formatNumber("DV{YY}{MM}-{SEQ:3}", { seq: 7, date: new Date("2026-11-15T10:00:00Z") })).toBe("DV2611-007");
  });
  it("utilise le fuseau Africa/Casablanca pour l'année", () => {
    // 30/06/2026 23:30 UTC = 01/07/2026 00:30 à Casablanca (UTC+1 selon tzdata)
    expect(formatNumber("{MM}-{SEQ:1}", { seq: 1, date: new Date("2026-06-30T23:30:00Z") })).toBe("07-1");
  });
  it("ne tronque pas une séquence plus longue que le remplissage", () => {
    expect(formatNumber("{SEQ:2}", { seq: 1234, date: new Date() })).toBe("1234");
  });
  it("refuse un format sans {SEQ}", () => {
    expect(validateFormat("FA-{YYYY}")).toBe(false);
    expect(validateFormat("FA-{YYYY}-{SEQ:5}")).toBe(true);
  });
  it("les formats par défaut sont valides", () => {
    for (const f of Object.values(DEFAULT_SEQUENCE_FORMATS)) expect(validateFormat(f)).toBe(true);
  });
});
