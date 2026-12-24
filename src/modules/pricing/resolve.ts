// Customer prices (wave D): the most precise rule wins. The customer's own rules come before its category's; for each,
// a rule on the product comes before one on the product's family, which comes before one on every product.
// A fixed price replaces the list price (no discount); a discount keeps the list price and fills the line discount.

export type PriceRuleView = {
  id: string; customerId: string | null; customerCategoryId: string | null;
  productId: string | null; productCategoryId: string | null; kind: "FIXED_PRICE" | "DISCOUNT_PERCENT"; value: string;
};
export type PriceContext = { customerId: string; customerCategoryId: string | null; productId: string; productCategoryId: string | null; listPriceHt: string };

export function resolvePrice(rules: readonly PriceRuleView[], c: PriceContext): { unitPriceHt: string; discountPercent: string; ruleId: string | null } {
  const parties: ((r: PriceRuleView) => boolean)[] = [(r) => r.customerId === c.customerId];
  if (c.customerCategoryId) parties.push((r) => r.customerCategoryId === c.customerCategoryId);
  const targets: ((r: PriceRuleView) => boolean)[] = [
    (r) => r.productId === c.productId && r.kind === "FIXED_PRICE",
    (r) => r.productId === c.productId && r.kind === "DISCOUNT_PERCENT",
    (r) => !!c.productCategoryId && r.productCategoryId === c.productCategoryId && r.productId === null,
    (r) => r.productId === null && r.productCategoryId === null,
  ];
  for (const party of parties) {
    for (const target of targets) {
      const r = rules.find((x) => party(x) && target(x));
      if (r) return r.kind === "FIXED_PRICE" ? { unitPriceHt: r.value, discountPercent: "0", ruleId: r.id } : { unitPriceHt: c.listPriceHt, discountPercent: r.value, ruleId: r.id };
    }
  }
  return { unitPriceHt: c.listPriceHt, discountPercent: "0", ruleId: null };
}
