import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { PriceRuleView } from "./resolve";

// Customer categories and customer prices (wave D). See resolve.ts for which rule applies.

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;
const optUuid = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional());
const value = z.string().transform((v) => v.replace(",", ".").replace(/\s/g, "")).pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, { message: "errors.amount_format" }));

export type CustomerCategoryRow = { id: string; name: string; customers: number };
export type PriceRuleRow = PriceRuleView & { party: string; target: string | null; targetKind: "product" | "category" | "all" };

export const listCustomerCategoriesSpec: ActionSpec<Record<string, never>, CustomerCategoryRow[]> = {
  permission: "catalog.prices.view", module: "crm", input: empty,
  handler: async ({ tx }) => (await tx.customerCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { customers: true } } } }))
    .map((c) => ({ id: c.id, name: c.name, customers: c._count.customers })),
};

const categoryInput = z.object({ id: optUuid, name: z.string().trim().min(1, { message: "errors.required" }).max(80) });
export const saveCustomerCategorySpec: ActionSpec<z.output<typeof categoryInput>, { id: string }> = {
  permission: "catalog.prices.update", module: "crm", input: categoryInput as unknown as z.ZodType<z.output<typeof categoryInput>>,
  handler: async ({ ctx, input, tx }) => {
    const clash = await tx.customerCategory.findFirst({ where: { name: { equals: input.name, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { id: true } });
    if (clash) throw new ActionError("CONFLICT", "errors.customer_category_exists", { name: ["errors.customer_category_exists"] });
    if (input.id) {
      const before = await tx.customerCategory.findUnique({ where: { id: input.id } });
      if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
      await tx.customerCategory.update({ where: { id: input.id }, data: { name: input.name } });
      await recordAudit(tx, ctx, { action: "customer_category.update", entity: "customer_category", entityId: input.id, before: { name: before.name }, after: { name: input.name } });
      return { id: input.id };
    }
    const c = await tx.customerCategory.create({ data: { tenantId: ctx.tenantId, name: input.name }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "customer_category.create", entity: "customer_category", entityId: c.id, after: { name: input.name } });
    return c;
  },
};

export const deleteCustomerCategorySpec: ActionSpec<{ id: string }, { id: string }> = {
  permission: "catalog.prices.update", module: "crm", input: z.object({ id: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const c = await tx.customerCategory.findUnique({ where: { id: input.id }, select: { name: true, _count: { select: { customers: true } } } });
    if (!c) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (c._count.customers > 0) throw new ActionError("CONFLICT", "errors.customer_category_in_use");
    await tx.priceRule.deleteMany({ where: { customerCategoryId: input.id } });
    await tx.customerCategory.delete({ where: { id: input.id } });
    await recordAudit(tx, ctx, { action: "customer_category.delete", entity: "customer_category", entityId: input.id, before: { name: c.name } });
    return input;
  },
};

/** Every rule, with readable names (the sales editor resolves prices from them in the browser). */
export async function loadPriceRules(tx: Parameters<ActionSpec<unknown, unknown>["handler"]>[0]["tx"]): Promise<PriceRuleRow[]> {
  const rules = await tx.priceRule.findMany({ orderBy: { createdAt: "asc" }, take: 5000 });
  const ids = (k: "customerId" | "customerCategoryId" | "productId" | "productCategoryId") => [...new Set(rules.map((r) => r[k]).filter((v): v is string => !!v))];
  const [cus, ccat, prod, pcat] = await Promise.all([
    tx.customer.findMany({ where: { id: { in: ids("customerId") } }, select: { id: true, name: true } }),
    tx.customerCategory.findMany({ where: { id: { in: ids("customerCategoryId") } }, select: { id: true, name: true } }),
    tx.product.findMany({ where: { id: { in: ids("productId") } }, select: { id: true, name: true, reference: true } }),
    tx.productCategory.findMany({ where: { id: { in: ids("productCategoryId") } }, select: { id: true, name: true } }),
  ]);
  const name = new Map<string, string>([...cus, ...ccat, ...pcat].map((x) => [x.id, x.name]));
  for (const p of prod) name.set(p.id, `${p.reference} — ${p.name}`);
  return rules.map((r) => ({
    id: r.id, customerId: r.customerId, customerCategoryId: r.customerCategoryId, productId: r.productId, productCategoryId: r.productCategoryId,
    kind: r.kind, value: r.value.toFixed(2),
    party: name.get(r.customerId ?? r.customerCategoryId ?? "") ?? "—",
    target: r.productId ? name.get(r.productId) ?? "—" : r.productCategoryId ? name.get(r.productCategoryId) ?? "—" : null,
    targetKind: r.productId ? "product" : r.productCategoryId ? "category" : "all",
  }));
}

export const listPriceRulesSpec: ActionSpec<Record<string, never>, PriceRuleRow[]> = {
  permission: "catalog.prices.view", module: "crm", input: empty,
  handler: ({ tx }) => loadPriceRules(tx),
};

const ruleInput = z.object({
  partyType: z.enum(["customer", "category"]),
  customerId: optUuid, customerCategoryId: optUuid,
  targetType: z.enum(["product", "category", "all"]),
  productId: optUuid, productCategoryId: optUuid,
  kind: z.enum(["FIXED_PRICE", "DISCOUNT_PERCENT"]),
  value,
}).superRefine((v, c) => {
  if (v.partyType === "customer" && !v.customerId) c.addIssue({ code: "custom", path: ["customerId"], message: "errors.required" });
  if (v.partyType === "category" && !v.customerCategoryId) c.addIssue({ code: "custom", path: ["customerCategoryId"], message: "errors.required" });
  if (v.targetType === "product" && !v.productId) c.addIssue({ code: "custom", path: ["productId"], message: "errors.required" });
  if (v.targetType === "category" && !v.productCategoryId) c.addIssue({ code: "custom", path: ["productCategoryId"], message: "errors.required" });
  if (v.kind === "FIXED_PRICE" && v.targetType !== "product") c.addIssue({ code: "custom", path: ["kind"], message: "errors.price_fixed_needs_product" });
  if (v.kind === "DISCOUNT_PERCENT" && (Number(v.value) <= 0 || Number(v.value) > 100)) c.addIssue({ code: "custom", path: ["value"], message: "errors.rate_format" });
});
type RuleInput = z.output<typeof ruleInput>;

export const savePriceRuleSpec: ActionSpec<RuleInput, { id: string }> = {
  permission: "catalog.prices.update", module: "crm", input: ruleInput as unknown as z.ZodType<RuleInput>,
  handler: async ({ ctx, input, tx }) => {
    const data = {
      customerId: input.partyType === "customer" ? input.customerId! : null,
      customerCategoryId: input.partyType === "category" ? input.customerCategoryId! : null,
      productId: input.targetType === "product" ? input.productId! : null,
      productCategoryId: input.targetType === "category" ? input.productCategoryId! : null,
      kind: input.kind, value: input.value,
    };
    // Every referenced record must exist in this company (read through RLS).
    const checks = await Promise.all([
      data.customerId ? tx.customer.count({ where: { id: data.customerId } }) : 1,
      data.customerCategoryId ? tx.customerCategory.count({ where: { id: data.customerCategoryId } }) : 1,
      data.productId ? tx.product.count({ where: { id: data.productId } }) : 1,
      data.productCategoryId ? tx.productCategory.count({ where: { id: data.productCategoryId } }) : 1,
    ]);
    if (checks.some((n) => n === 0)) throw new ActionError("NOT_FOUND", "errors.notFound");
    // One rule per party, target and kind: saving again replaces the value.
    const existing = await tx.priceRule.findFirst({ where: { customerId: data.customerId, customerCategoryId: data.customerCategoryId, productId: data.productId, productCategoryId: data.productCategoryId, kind: data.kind }, select: { id: true, value: true } });
    if (existing) {
      await tx.priceRule.update({ where: { id: existing.id }, data: { value: data.value } });
      await recordAudit(tx, ctx, { action: "price_rule.update", entity: "price_rule", entityId: existing.id, before: { value: existing.value.toFixed(2) }, after: data });
      return { id: existing.id };
    }
    const r = await tx.priceRule.create({ data: { tenantId: ctx.tenantId, ...data, createdBy: ctx.membershipId }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "price_rule.create", entity: "price_rule", entityId: r.id, after: data });
    return r;
  },
};

export const deletePriceRuleSpec: ActionSpec<{ id: string }, { id: string }> = {
  permission: "catalog.prices.update", module: "crm", input: z.object({ id: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const r = await tx.priceRule.findUnique({ where: { id: input.id } });
    if (!r) throw new ActionError("NOT_FOUND", "errors.notFound");
    await tx.priceRule.delete({ where: { id: input.id } });
    await recordAudit(tx, ctx, { action: "price_rule.delete", entity: "price_rule", entityId: input.id, before: { kind: r.kind, value: r.value.toFixed(2) } });
    return input;
  },
};

export type PriceOptions = { customers: { id: string; name: string }[]; products: { id: string; name: string }[]; productCategories: { id: string; name: string }[] };
export const listPriceOptionsSpec: ActionSpec<Record<string, never>, PriceOptions> = {
  permission: "catalog.prices.view", module: "crm", input: empty,
  handler: async ({ tx }) => ({
    customers: (await tx.customer.findMany({ where: { active: true }, orderBy: { name: "asc" }, take: 5000, select: { id: true, code: true, name: true } })).map((c) => ({ id: c.id, name: `${c.name} (${c.code})` })),
    products: (await tx.product.findMany({ where: { active: true }, orderBy: { name: "asc" }, take: 5000, select: { id: true, reference: true, name: true } })).map((p) => ({ id: p.id, name: `${p.reference} — ${p.name}` })),
    productCategories: await tx.productCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  }),
};
