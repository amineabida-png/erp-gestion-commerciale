import { describe, expect, it } from "vitest";
import { cashStamp } from "@/modules/sales/payments/stamp";

describe("timbre sur les espèces (CGI art. 252-I-B, 0,25 %)", () => {
  it("calculé au centime, arrondi demi vers le haut (cas calculés à la main)", () => {
    expect(cashStamp("960", "0.25")).toBe("2.40");
    expect(cashStamp("333.33", "0.25")).toBe("0.83"); // 0,833325
    expect(cashStamp("1", "0.25")).toBe("0.00"); // 0,0025
    expect(cashStamp("2", "0.25")).toBe("0.01"); // 0,005 → 0,01
    expect(cashStamp("19999.99", "0.25")).toBe("50.00"); // 49,999975
    expect(cashStamp("1234567.89", "0.25")).toBe("3086.42"); // 3 086,419725
  });
});
