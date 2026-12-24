import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { createCustomerSpec, getCustomerSpec, updateCustomerSpec } from "@/modules/crm/customers/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { createPaymentSpec } from "@/modules/sales/payments/specs";
import { getDunningLetterSpec, listDunningSpec, recordDunningSpec } from "@/modules/dunning/specs";
import { deleteCustomerCategorySpec, deletePriceRuleSpec, listPriceRulesSpec, saveCustomerCategorySpec, savePriceRuleSpec } from "@/modules/pricing/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
const TODAY = casablancaToday().toISOString().slice(0, 10);
const FIRST = `${TODAY.slice(0, 7)}-01`;
const backdated = TODAY !== FIRST;

beforeAll(async () => {
  A = await salesCompany();
});

describe("tarifs clients", () => {
  it("catégorie de clients, règle par catégorie puis par client ; prix fixe seulement sur un produit", async () => {
    const gros = dataOf(await runAction(saveCustomerCategorySpec, A.ctx, { name: "Grossistes" })).id;
    expect(msg(await runAction(saveCustomerCategorySpec, A.ctx, { name: "grossistes" }))).toBe("errors.customer_category_exists");
    dataOf(await runAction(updateCustomerSpec, A.ctx, { id: A.customer, kind: "INDIVIDUAL", name: "Client Comptant", billingAddress: "12 rue Atlas", billingCity: "Casablanca", paymentTermDays: "0", categoryId: gros }));
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id: A.customer }))).toMatchObject({ categoryId: gros, categoryName: "Grossistes" });
    dataOf(await runAction(savePriceRuleSpec, A.ctx, { partyType: "category", customerCategoryId: gros, targetType: "all", kind: "DISCOUNT_PERCENT", value: "5" }));
    const bad = await runAction(savePriceRuleSpec, A.ctx, { partyType: "customer", customerId: A.customer, targetType: "all", kind: "FIXED_PRICE", value: "70" });
    expect(bad.ok ? null : bad.error.fieldErrors?.kind).toEqual(["errors.price_fixed_needs_product"]);
    const fixed = dataOf(await runAction(savePriceRuleSpec, A.ctx, { partyType: "customer", customerId: A.customer, targetType: "product", productId: A.product, kind: "FIXED_PRICE", value: "72,50" })).id;
    // Enregistrer à nouveau la même règle remplace sa valeur.
    expect(dataOf(await runAction(savePriceRuleSpec, A.ctx, { partyType: "customer", customerId: A.customer, targetType: "product", productId: A.product, kind: "FIXED_PRICE", value: "71" })).id).toBe(fixed);
    const rules = dataOf(await runAction(listPriceRulesSpec, A.ctx, {}));
    expect(rules.map((r) => [r.party, r.targetKind, r.kind, r.value])).toEqual([["Grossistes", "all", "DISCOUNT_PERCENT", "5.00"], ["Client Comptant", "product", "FIXED_PRICE", "71.00"]]);
    // L'éditeur de vente reçoit les règles et la catégorie du client.
    const opts = dataOf(await runAction(salesSpecs.INVOICE.options, A.ctx, {}));
    expect(opts.priceRules).toHaveLength(2);
    expect(opts.customers.find((c) => c.id === A.customer)?.categoryId).toBe(gros);
    // Une catégorie utilisée ne se supprime pas.
    expect(msg(await runAction(deleteCustomerCategorySpec, A.ctx, { id: gros }))).toBe("errors.customer_category_in_use");
    dataOf(await runAction(deletePriceRuleSpec, A.ctx, { id: fixed }));
  });

  it("droits : un commercial voit les tarifs mais ne change ni règle ni catégorie d'un client", async () => {
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(dataOf(await runAction(listPriceRulesSpec, rep.ctx, {}))).toHaveLength(1);
    expect(code(await runAction(savePriceRuleSpec, rep.ctx, { partyType: "customer", customerId: A.customer, targetType: "all", kind: "DISCOUNT_PERCENT", value: "50" }))).toBe("FORBIDDEN");
    const c = dataOf(await runAction(createCustomerSpec, rep.ctx, { kind: "INDIVIDUAL", name: "Client du commercial", billingAddress: "1 rue", billingCity: "Fès" })).id;
    const cat = (await platformDb.customerCategory.findFirstOrThrow({ where: { tenantId: A.tenantId } })).id;
    const r = await runAction(updateCustomerSpec, rep.ctx, { id: c, kind: "INDIVIDUAL", name: "Client du commercial", billingAddress: "1 rue", billingCity: "Fès", categoryId: cat });
    expect(code(r)).toBe("FORBIDDEN");
    // Sans le champ, la fiche se modifie et garde sa catégorie.
    dataOf(await runAction(updateCustomerSpec, rep.ctx, { id: A.customer, kind: "INDIVIDUAL", name: "Client Comptant", billingAddress: "12 rue Atlas", billingCity: "Rabat", paymentTermDays: "0" }));
    expect((await platformDb.customer.findUniqueOrThrow({ where: { id: A.customer } })).categoryId).toBe(cat);
  });
});

describe("relances d'impayés", () => {
  it("liste des clients en retard, relance enregistrée, lettre avec factures et historique", async () => {
    if (!backdated) return; // une facture échue exige une date antérieure à aujourd'hui dans l'exercice
    const late = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client en retard", billingAddress: "1 rue", billingCity: "Fès", paymentTermDays: "0" })).id;
    const inv = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, {
      customerId: late, date: FIRST, paymentMode: "VIREMENT",
      lines: [{ productId: A.product, description: "Ciment", unit: "UNIT", quantity: "5", unitPriceHt: "80", discountPercent: "0", vatCode: "VAT_20" }],
    })).id;
    dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id: inv })); // 480 TTC
    dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: late, date: TODAY, method: "VIREMENT", reference: "P1", amount: "100", allocations: [{ invoiceId: inv, amount: "100" }] }));
    const list = dataOf(await runAction(listDunningSpec, A.ctx, {}));
    expect(list.find((r) => r.customerId === late)).toMatchObject({ invoices: 1, overdue: "380.00", last: null, nextLevel: 1 });
    const id = dataOf(await runAction(recordDunningSpec, A.ctx, { customerId: late, level: 1, language: "ar" })).id;
    const letter = dataOf(await runAction(getDunningLetterSpec, A.ctx, { id }));
    expect(letter).toMatchObject({ level: 1, language: "ar", amountDue: "380.00", customer: { name: "Client en retard" } });
    expect(letter.invoices.map((i) => i.id)).toEqual([inv]);
    expect(dataOf(await runAction(listDunningSpec, A.ctx, {})).find((r) => r.customerId === late)).toMatchObject({ last: { id, level: 1 }, nextLevel: 2 });
    // Une relance envoyée ne se modifie pas.
    await expect(platformDb.dunningLetter.update({ where: { id }, data: { level: 3 } })).rejects.toThrow();
  });

  it("client sans retard : rien à relancer ; droits", async () => {
    expect(msg(await runAction(recordDunningSpec, A.ctx, { customerId: A.customer, level: 1, language: "fr" }))).toBe("errors.dunning_nothing_overdue");
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(listDunningSpec, rep.ctx, {}))).toBe("FORBIDDEN");
    const acc = await memberContext(A.tenantId, "accountant");
    expect((await runAction(listDunningSpec, acc.ctx, {})).ok).toBe(true);
    expect(code(await runAction(recordDunningSpec, acc.ctx, { customerId: A.customer, level: 1, language: "fr" }))).toBe("FORBIDDEN");
  });
});
