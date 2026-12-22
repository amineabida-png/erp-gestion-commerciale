import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { createProductSpec, updateProductSpec } from "@/modules/catalog/products/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { salesRemaining, salesTransform } from "@/modules/sales/documents/transform";
import { adminContext, memberContext } from "../helpers/context";
import { ensureFiscalVatRules } from "../helpers/fixtures";

type R = { ok: boolean; error?: { code: string; messageKey?: string } };
const code = (r: R) => (r.ok ? "OK" : r.error!.code);
const msg = (r: R) => (r.ok ? "OK" : r.error!.messageKey);
const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};

let A: Awaited<ReturnType<typeof adminContext>>;
let customer: string, product: string;
type T = keyof typeof salesSpecs;

async function validated(type: T, lines: Record<string, unknown>[]) {
  const id = dataOf(await runAction(salesSpecs[type].createDraft, A.ctx, { customerId: customer, date: "2026-12-22", paymentMode: "VIREMENT", lines })).id;
  dataOf(await runAction(salesWorkflow[type].validate, A.ctx, { id }));
  return id;
}
const transform = (target: Exclude<T, "QUOTE">, sourceId: string, lines?: { sourceLineId: string; quantity: string }[]) =>
  runAction(salesTransform[target], A.ctx, { sourceId, ...(lines ? { lines } : {}) });
const linesOf = async (type: T, id: string) => dataOf(await runAction(salesSpecs[type].get, A.ctx, { id })).lines;
const validate = (type: T, id: string) => runAction(salesWorkflow[type].validate, A.ctx, { id });
const orderLine = () => ({ productId: product, description: "Ciment 35 kg", unit: "UNIT", quantity: "10", unitPriceHt: "80", discountPercent: "5", vatCode: "VAT_20" });

beforeAll(async () => {
  await ensureFiscalVatRules();
  A = await adminContext();
  await platformDb.companyProfile.update({ where: { tenantId: A.tenantId }, data: { ifNumber: "12345678", tpNumber: "25789654" } });
  customer = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Chantier Atlas", billingAddress: "7 rue Atlas", billingCity: "Casablanca" })).id;
  product = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "CIM-35", name: "Ciment 35 kg", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "80" })).id;
});

describe("documents de vente : transformations", () => {
  it("devis → commande reprend client, lignes, prix et remises, avec le lien vers le devis", async () => {
    const q = await validated("QUOTE", [orderLine()]);
    const { id } = dataOf(await transform("SALES_ORDER", q));
    const d = dataOf(await runAction(salesSpecs.SALES_ORDER.get, A.ctx, { id }));
    expect(d).toMatchObject({ status: "DRAFT", customerId: customer, sourceDocumentId: q, totalHt: "760.00" });
    expect(d.lines[0]).toMatchObject({ quantity: "10", unitPriceHt: "80.00", discountPercent: "5.00", productId: product });
    expect(d.lines[0].sourceLineId).toBe((await linesOf("QUOTE", q))[0].id);
  });

  it("commande de 10 → livraison de 4 → reste 6 ; une livraison de 7 est refusée", async () => {
    const o = await validated("SALES_ORDER", [orderLine()]);
    const [ol] = await linesOf("SALES_ORDER", o);
    const d1 = dataOf(await transform("DELIVERY", o, [{ sourceLineId: ol.id, quantity: "4" }])).id;
    expect(code(await validate("DELIVERY", d1))).toBe("OK");
    expect(msg(await transform("DELIVERY", o, [{ sourceLineId: ol.id, quantity: "7" }]))).toBe("errors.quantity_exceeds_remaining");
    const rest = dataOf(await transform("DELIVERY", o)).id;
    expect((await linesOf("DELIVERY", rest))[0].quantity).toBe("6");
  });

  it("deux brouillons du même reste : le premier validé passe, le second est refusé à la validation", async () => {
    const o = await validated("SALES_ORDER", [orderLine()]);
    const [ol] = await linesOf("SALES_ORDER", o);
    const a = dataOf(await transform("INVOICE", o, [{ sourceLineId: ol.id, quantity: "6" }])).id;
    const b = dataOf(await transform("INVOICE", o, [{ sourceLineId: ol.id, quantity: "6" }])).id;
    expect(code(await validate("INVOICE", a))).toBe("OK");
    expect(msg(await validate("INVOICE", b))).toBe("errors.quantity_exceeds_remaining");
  });

  it("commande facturée en direct puis via livraison : jamais plus que la quantité commandée", async () => {
    const o = await validated("SALES_ORDER", [orderLine()]);
    const [ol] = await linesOf("SALES_ORDER", o);
    expect(code(await validate("INVOICE", dataOf(await transform("INVOICE", o, [{ sourceLineId: ol.id, quantity: "8" }])).id))).toBe("OK");
    const dl = dataOf(await transform("DELIVERY", o)).id;
    expect(code(await validate("DELIVERY", dl))).toBe("OK");
    const [deliveryLine] = await linesOf("DELIVERY", dl);
    expect(msg(await transform("INVOICE", dl, [{ sourceLineId: deliveryLine.id, quantity: "3" }]))).toBe("errors.quantity_exceeds_remaining");
    expect((await linesOf("INVOICE", dataOf(await transform("INVOICE", dl)).id))[0].quantity).toBe("2");
  });

  it("un brouillon transformé modifié garde le lien vers sa ligne d'origine et reste plafonné", async () => {
    const o = await validated("SALES_ORDER", [orderLine()]);
    const draftId = dataOf(await transform("DELIVERY", o)).id;
    const d = dataOf(await runAction(salesSpecs.DELIVERY.get, A.ctx, { id: draftId }));
    const l = d.lines[0];
    await runAction(salesSpecs.DELIVERY.updateDraft, A.ctx, {
      id: draftId, customerId: customer, date: "2026-12-22",
      lines: [{ productId: l.productId, description: l.description, unit: l.unit, quantity: "12", unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent, vatCode: l.vatCode, sourceLineId: l.sourceLineId }],
    });
    expect(msg(await validate("DELIVERY", draftId))).toBe("errors.quantity_exceeds_remaining");
  });

  it("source annulée ou brouillon → transformation refusée ; chaîne non permise → refusée", async () => {
    const q = await validated("QUOTE", [orderLine()]);
    await runAction(salesWorkflow.QUOTE.cancel!, A.ctx, { id: q });
    expect(msg(await transform("SALES_ORDER", q))).toBe("errors.source_not_validated");
    const draftQuote = dataOf(await runAction(salesSpecs.QUOTE.createDraft, A.ctx, { customerId: customer, date: "2026-12-22", lines: [orderLine()] })).id;
    expect(msg(await transform("SALES_ORDER", draftQuote))).toBe("errors.source_not_validated");
    const q2 = await validated("QUOTE", [orderLine()]);
    expect(msg(await transform("CREDIT_NOTE", q2))).toBe("errors.transform_not_allowed");
    expect(msg(await transform("DELIVERY", q2))).toBe("errors.transform_not_allowed");
  });

  it("une source annulée après la création du brouillon bloque sa validation", async () => {
    const o = await validated("SALES_ORDER", [orderLine()]);
    const dl = dataOf(await transform("DELIVERY", o)).id;
    await runAction(salesWorkflow.SALES_ORDER.cancel!, A.ctx, { id: o });
    expect(msg(await validate("DELIVERY", dl))).toBe("errors.source_not_validated");
  });

  it("avoirs : plafonnés à la quantité facturée moins les avoirs validés ; prix et TVA de la facture conservés", async () => {
    const inv = await validated("INVOICE", [orderLine()]);
    await runAction(updateProductSpec, A.ctx, { id: product, kind: "STOCK", reference: "CIM-35", name: "Ciment 35 kg", unit: "UNIT", vatCode: "VAT_10", salePriceHt: "95" });
    const [il] = await linesOf("INVOICE", inv);
    const c1 = dataOf(await transform("CREDIT_NOTE", inv, [{ sourceLineId: il.id, quantity: "3" }])).id;
    expect((await linesOf("CREDIT_NOTE", c1))[0]).toMatchObject({ unitPriceHt: "80.00", discountPercent: "5.00", vatCode: "VAT_20", vatRate: "20.00", quantity: "3" });
    expect(dataOf(await runAction(salesSpecs.CREDIT_NOTE.get, A.ctx, { id: c1 }))).toMatchObject({ totalHt: "228.00", totalVat: "45.60", totalTtc: "273.60" });
    expect(code(await validate("CREDIT_NOTE", c1))).toBe("OK");
    expect(msg(await transform("CREDIT_NOTE", inv, [{ sourceLineId: il.id, quantity: "8" }]))).toBe("errors.quantity_exceeds_remaining");
    expect(code(await transform("CREDIT_NOTE", inv, [{ sourceLineId: il.id, quantity: "7" }]))).toBe("OK");
    await runAction(updateProductSpec, A.ctx, { id: product, kind: "STOCK", reference: "CIM-35", name: "Ciment 35 kg", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "80" });
  });

  it("un avoir modifié à la main ne peut changer ni prix ni TVA, et un avoir sans facture d'origine ne se valide pas", async () => {
    const inv = await validated("INVOICE", [orderLine()]);
    const c = dataOf(await transform("CREDIT_NOTE", inv)).id;
    const l = (await linesOf("CREDIT_NOTE", c))[0];
    await runAction(salesSpecs.CREDIT_NOTE.updateDraft, A.ctx, {
      id: c, customerId: customer, date: "2026-12-22",
      lines: [{ productId: l.productId, description: l.description, unit: l.unit, quantity: "1", unitPriceHt: "999", discountPercent: l.discountPercent, vatCode: l.vatCode, sourceLineId: l.sourceLineId }],
    });
    expect(msg(await validate("CREDIT_NOTE", c))).toBe("errors.credit_note_must_match_invoice");
    const free = dataOf(await runAction(salesSpecs.CREDIT_NOTE.createDraft, A.ctx, { customerId: customer, date: "2026-12-22", lines: [orderLine()] })).id;
    expect(msg(await validate("CREDIT_NOTE", free))).toBe("errors.credit_note_requires_invoice");
  });

  it("droits : il faut pouvoir créer le document cible ; le magasinier ne transforme pas un devis", async () => {
    const q = await validated("QUOTE", [orderLine()]);
    const stock = await memberContext(A.tenantId, "stock_manager");
    expect(code(await runAction(salesTransform.SALES_ORDER, stock.ctx, { sourceId: q }))).toBe("FORBIDDEN");
    const acc = await memberContext(A.tenantId, "external_accountant");
    const inv = await validated("INVOICE", [orderLine()]);
    expect(code(await runAction(salesTransform.CREDIT_NOTE, acc.ctx, { sourceId: inv }))).toBe("FORBIDDEN");
  });
});

describe("documents de vente : lectures pour les écrans", () => {
  it("quantités restantes par ligne pour chaque cible permise", async () => {
    const o = await validated("SALES_ORDER", [orderLine()]);
    const [ol] = await linesOf("SALES_ORDER", o);
    await validate("DELIVERY", dataOf(await transform("DELIVERY", o, [{ sourceLineId: ol.id, quantity: "4" }])).id);
    const r = dataOf(await runAction(salesRemaining.SALES_ORDER, A.ctx, { id: o }));
    expect(r.targets).toEqual(["DELIVERY", "INVOICE"]);
    expect(r.lines[0]).toMatchObject({ id: ol.id, description: "Ciment 35 kg", quantity: "10", remaining: { DELIVERY: "6", INVOICE: "10" } });
  });

  it("listes de choix de l'éditeur : clients et produits actifs, taux en vigueur, jamais le prix d'achat", async () => {
    const opts = dataOf(await runAction(salesSpecs.INVOICE.options, A.ctx, {}));
    expect(opts.customers.map((c) => c.id)).toContain(customer);
    expect(opts.products.find((p) => p.id === product)).toMatchObject({ reference: "CIM-35", salePriceHt: "80.00", vatCode: "VAT_20", unit: "UNIT" });
    expect(opts.vatRates.map((v) => v.code)).toEqual(expect.arrayContaining(["VAT_20", "VAT_10", "VAT_EXEMPT"]));
    expect(JSON.stringify(opts)).not.toMatch(/purchase/i);
  });
});
