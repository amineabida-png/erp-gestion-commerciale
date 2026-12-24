import { describe, expect, it } from "vitest";
import {
  bracketOf, certifierOf, declarationDeadline, fineApplies, fineFor, lateSanction, maxConventionDays, monthsLate, quarterOf, termStart,
} from "@/modules/payment-terms/law";

// Loi 69-21, Bulletin officiel n° 7204 du 15/06/2023 (Code de commerce, art. 78-1 à 78-10 ; dispositions transitoires).
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const ymd = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);

describe("point de départ du délai (art. 78-2)", () => {
  it("facture émise dans le mois de la livraison : date de la facture", () => {
    expect(ymd(termStart({ invoiceDate: d("2026-03-20"), deliveryDate: d("2026-03-05") }))).toBe("2026-03-20");
  });
  it("facture émise après la fin du mois de la livraison : fin de ce mois (al. 4)", () => {
    expect(ymd(termStart({ invoiceDate: d("2026-04-10"), deliveryDate: d("2026-03-05") }))).toBe("2026-03-31");
    expect(ymd(termStart({ invoiceDate: d("2026-03-10"), deliveryDate: d("2026-02-14") }))).toBe("2026-02-28");
  });
  it("sans date de livraison : date de la facture", () => {
    expect(ymd(termStart({ invoiceDate: d("2026-04-10"), deliveryDate: null }))).toBe("2026-04-10");
  });
  it("transactions périodiques d'un mois au plus : 1er jour du mois suivant (al. 5)", () => {
    expect(ymd(termStart({ invoiceDate: d("2026-03-31"), deliveryDate: d("2026-03-02"), periodic: true }))).toBe("2026-04-01");
    expect(ymd(termStart({ invoiceDate: d("2026-12-31"), deliveryDate: null, periodic: true }))).toBe("2027-01-01");
  });
  it("établissement public : date du constat du service fait quand elle est connue (al. 3)", () => {
    expect(ymd(termStart({ invoiceDate: d("2026-03-20"), deliveryDate: d("2026-03-05"), publicEntity: true, serviceVerifiedAt: d("2026-05-02") }))).toBe("2026-05-02");
    expect(ymd(termStart({ invoiceDate: d("2026-03-20"), deliveryDate: null, publicEntity: true, serviceVerifiedAt: null }))).toBe("2026-03-20");
  });
});

describe("plafond des conventions (art. 78-2, al. 2 et 6)", () => {
  it("120 jours, ou le délai du décret sectoriel (180 au plus)", () => {
    expect(maxConventionDays(null)).toBe(120);
    expect(maxConventionDays(150)).toBe(150);
    expect(maxConventionDays(400)).toBe(180);
  });
});

describe("tranches de chiffre d'affaires", () => {
  it("bornes du texte", () => {
    expect(bracketOf(null)).toBe(null);
    expect(bracketOf("2000000")).toBe("EXEMPT");
    expect(bracketOf("2000000.01")).toBe("T2_10");
    expect(bracketOf("10000000")).toBe("T2_10");
    expect(bracketOf("50000000")).toBe("T10_50");
    expect(bracketOf("50000000.01")).toBe("T50_200");
    expect(bracketOf("200000000")).toBe("T50_200");
    expect(bracketOf("500000000")).toBe("T200_500");
    expect(bracketOf("500000001")).toBe("T500");
  });
  it("visa : commissaire aux comptes à partir de 50 M DH, sinon expert-comptable ou comptable agréé (art. 78-4)", () => {
    expect(certifierOf("50000000")).toBe("AUDITOR");
    expect(certifierOf("49999999.99")).toBe("ACCOUNTANT");
  });
  it("sanction de défaut ou retard de déclaration (art. 78-6)", () => {
    expect(lateSanction("T2_10")).toBe(5000);
    expect(lateSanction("T10_50")).toBe(12500);
    expect(lateSanction("T50_200")).toBe(50000);
    expect(lateSanction("T200_500")).toBe(125000);
    expect(lateSanction("T500")).toBe(250000);
    expect(lateSanction("EXEMPT")).toBe(0);
  });
});

describe("champ de l'amende (art. 78-3 et dispositions transitoires)", () => {
  it("entreprise exemptée ou chiffre d'affaires inconnu : pas d'amende", () => {
    expect(fineApplies({ bracket: "EXEMPT", invoiceDate: d("2026-01-10"), totalTtc: "50000" })).toBe(false);
    expect(fineApplies({ bracket: null, invoiceDate: d("2026-01-10"), totalTtc: "50000" })).toBe(false);
  });
  it("entrée en vigueur par tranche", () => {
    expect(fineApplies({ bracket: "T50_200", invoiceDate: d("2023-07-01"), totalTtc: "50000" })).toBe(true);
    expect(fineApplies({ bracket: "T50_200", invoiceDate: d("2023-06-30"), totalTtc: "50000" })).toBe(false);
    expect(fineApplies({ bracket: "T10_50", invoiceDate: d("2023-12-31"), totalTtc: "50000" })).toBe(false);
    expect(fineApplies({ bracket: "T10_50", invoiceDate: d("2024-01-01"), totalTtc: "50000" })).toBe(true);
    expect(fineApplies({ bracket: "T2_10", invoiceDate: d("2024-12-31"), totalTtc: "50000" })).toBe(false);
    expect(fineApplies({ bracket: "T2_10", invoiceDate: d("2025-01-01"), totalTtc: "50000" })).toBe(true);
  });
  it("facture avant le 01/01/2025 de 10 000 DH TTC au plus : pas d'amende", () => {
    expect(fineApplies({ bracket: "T50_200", invoiceDate: d("2024-06-01"), totalTtc: "10000" })).toBe(false);
    expect(fineApplies({ bracket: "T50_200", invoiceDate: d("2024-06-01"), totalTtc: "10000.01" })).toBe(true);
    expect(fineApplies({ bracket: "T50_200", invoiceDate: d("2025-01-01"), totalTtc: "10000" })).toBe(true);
  });
});

describe("calcul de l'amende (art. 78-3)", () => {
  it("mois de retard : chaque mois commencé compte", () => {
    expect(monthsLate(d("2026-03-31"), d("2026-03-31"))).toBe(0);
    expect(monthsLate(d("2026-03-31"), d("2026-04-01"))).toBe(1);
    expect(monthsLate(d("2026-03-15"), d("2026-04-15"))).toBe(1);
    expect(monthsLate(d("2026-03-15"), d("2026-04-16"))).toBe(2);
    expect(monthsLate(d("2026-01-31"), d("2026-02-28"))).toBe(1);
    expect(monthsLate(d("2026-01-31"), d("2026-03-01"))).toBe(2);
  });
  it("taux directeur pour le premier mois, plus 0,85 % par mois ou fraction supplémentaire, sur le TTC impayé", () => {
    expect(fineFor({ amount: "12000", months: 0, bamRatePercent: "2.25" })).toEqual({ ratePercent: "0.00", amount: "0.00" });
    expect(fineFor({ amount: "12000", months: 1, bamRatePercent: "2.25" })).toEqual({ ratePercent: "2.25", amount: "270.00" });
    expect(fineFor({ amount: "12000", months: 3, bamRatePercent: "2.25" })).toEqual({ ratePercent: "3.95", amount: "474.00" });
    expect(fineFor({ amount: "1000.10", months: 2, bamRatePercent: "2.50" })).toEqual({ ratePercent: "3.35", amount: "33.50" });
  });
});

describe("déclaration trimestrielle (art. 78-4)", () => {
  it("trimestre d'une date et date limite : fin du mois suivant le trimestre", () => {
    expect(quarterOf(d("2026-05-17"))).toEqual({ year: 2026, quarter: 2 });
    expect(ymd(declarationDeadline(2026, 1))).toBe("2026-04-30");
    expect(ymd(declarationDeadline(2026, 4))).toBe("2027-01-31");
  });
});
