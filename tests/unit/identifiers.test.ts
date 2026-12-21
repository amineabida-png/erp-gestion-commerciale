import { describe, expect, it } from "vitest";
import { cnssSchema, iceSchema, ifSchema, normalizeDigits, phoneMaSchema, rcSchema, tpSchema } from "@/lib/morocco/identifiers";

describe("identifiants marocains", () => {
  it("ICE avec espaces → 15 chiffres valides", () => {
    expect(iceSchema.parse("001 525 362 000 088")).toBe("001525362000088");
  });
  it("ICE avec tirets et points → normalisé", () => {
    expect(iceSchema.parse("001-525.362-000-088")).toBe("001525362000088");
  });
  it("ICE de 14 chiffres → errors.ice_length", () => {
    const r = iceSchema.safeParse("00152536200008");
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("errors.ice_length");
  });
  it("ICE en chiffres arabes-indiens → normalisé et valide", () => {
    expect(iceSchema.parse("٠٠١٥٢٥٣٦٢٠٠٠٠٨٨")).toBe("001525362000088");
  });
  it("ICE avec lettres → refusé", () => {
    expect(iceSchema.safeParse("00152536200008A").success).toBe(false);
  });
  it("normalizeDigits convertit aussi les chiffres persans", () => {
    expect(normalizeDigits("۱۲۳")).toBe("123");
  });
  it("IF : 1 à 10 chiffres", () => {
    expect(ifSchema.parse("40 123 456")).toBe("40123456");
    expect(ifSchema.safeParse("12345678901").success).toBe(false);
    expect(ifSchema.safeParse("").success).toBe(false);
  });
  it("RC : numéro + ville du tribunal", () => {
    expect(rcSchema.parse({ number: "123 456", city: " Casablanca " })).toEqual({ number: "123456", city: "Casablanca" });
    expect(rcSchema.safeParse({ number: "123", city: "" }).success).toBe(false);
  });
  it("TP et CNSS : chiffres uniquement", () => {
    expect(tpSchema.parse("35 123 456")).toBe("35123456");
    expect(cnssSchema.parse("1234567")).toBe("1234567");
    expect(cnssSchema.safeParse("12a").success).toBe(false);
  });
  it("téléphone : 06… → +2126…", () => {
    expect(phoneMaSchema.parse("0612345678")).toBe("+212612345678");
    expect(phoneMaSchema.parse("+212 5 22 12 34 56")).toBe("+212522123456");
    expect(phoneMaSchema.parse("00212612345678")).toBe("+212612345678");
    expect(phoneMaSchema.safeParse("061234567").success).toBe(false);
  });
});
