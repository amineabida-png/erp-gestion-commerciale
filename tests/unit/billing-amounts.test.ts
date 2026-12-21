import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { addOneMonth, computeInvoiceAmounts } from "@/platform/admin/billing/amounts";

const D = (v: string) => new Prisma.Decimal(v);
const fmt = (a: ReturnType<typeof computeInvoiceAmounts>) => [a.amountHt.toFixed(2), a.vatAmount.toFixed(2), a.amountTtc.toFixed(2)];

describe("montants d'une facture d'abonnement (arrondi commercial au centime)", () => {
  it("cas calculés à la main", () => {
    expect(fmt(computeInvoiceAmounts(D("299.00"), D("20")))).toEqual(["299.00", "59.80", "358.80"]);
    expect(fmt(computeInvoiceAmounts(D("199.99"), D("20")))).toEqual(["199.99", "40.00", "239.99"]);
    expect(fmt(computeInvoiceAmounts(D("0.05"), D("20")))).toEqual(["0.05", "0.01", "0.06"]);
    expect(fmt(computeInvoiceAmounts(D("0.02"), D("20")))).toEqual(["0.02", "0.00", "0.02"]);
    expect(fmt(computeInvoiceAmounts(D("1234.56"), D("10")))).toEqual(["1234.56", "123.46", "1358.02"]);
  });
});

describe("période mensuelle", () => {
  it("ajoute un mois calendaire, en ramenant au dernier jour du mois si besoin", () => {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    expect(iso(addOneMonth(new Date("2027-01-15T00:00:00Z")))).toBe("2027-02-15");
    expect(iso(addOneMonth(new Date("2027-01-31T00:00:00Z")))).toBe("2027-02-28");
    expect(iso(addOneMonth(new Date("2028-01-31T00:00:00Z")))).toBe("2028-02-29");
    expect(iso(addOneMonth(new Date("2027-12-31T00:00:00Z")))).toBe("2028-01-31");
  });
});
