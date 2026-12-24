import { describe, expect, it } from "vitest";
import { resolvePrice, type PriceRuleView } from "@/modules/pricing/resolve";

const rule = (over: Partial<PriceRuleView>): PriceRuleView => ({ id: Math.random().toString(36), customerId: null, customerCategoryId: null, productId: null, productCategoryId: null, kind: "DISCOUNT_PERCENT", value: "5", ...over });
const ctx = { customerId: "C1", customerCategoryId: "CAT-GROS", productId: "P1", productCategoryId: "FAM-CIMENT", listPriceHt: "80.00" };

describe("tarifs clients : le plus précis l'emporte", () => {
  it("sans règle : prix catalogue", () => {
    expect(resolvePrice([], ctx)).toEqual({ unitPriceHt: "80.00", discountPercent: "0", ruleId: null });
  });
  it("client avant catégorie ; produit avant famille avant tous les produits ; prix fixe avant remise", () => {
    const all = rule({ customerCategoryId: "CAT-GROS", value: "3" });
    const fam = rule({ customerCategoryId: "CAT-GROS", productCategoryId: "FAM-CIMENT", value: "7" });
    const own = rule({ customerId: "C1", value: "2" });
    const fixed = rule({ customerId: "C1", productId: "P1", kind: "FIXED_PRICE", value: "72.50" });
    const disc = rule({ customerId: "C1", productId: "P1", value: "10" });
    expect(resolvePrice([all], ctx)).toMatchObject({ unitPriceHt: "80.00", discountPercent: "3" });
    expect(resolvePrice([all, fam], ctx)).toMatchObject({ discountPercent: "7", ruleId: fam.id });
    expect(resolvePrice([all, fam, own], ctx)).toMatchObject({ discountPercent: "2", ruleId: own.id });
    expect(resolvePrice([all, fam, own, disc], ctx)).toMatchObject({ discountPercent: "10" });
    expect(resolvePrice([all, fam, own, disc, fixed], ctx)).toEqual({ unitPriceHt: "72.50", discountPercent: "0", ruleId: fixed.id });
  });
  it("une règle d'un autre client, d'une autre catégorie ou d'une autre famille ne s'applique pas", () => {
    const rules = [rule({ customerId: "C2" }), rule({ customerCategoryId: "CAT-DETAIL" }), rule({ customerId: "C1", productCategoryId: "FAM-FER" })];
    expect(resolvePrice(rules, ctx).ruleId).toBeNull();
    expect(resolvePrice([rule({ customerCategoryId: "CAT-GROS" })], { ...ctx, customerCategoryId: null }).ruleId).toBeNull();
  });
});
