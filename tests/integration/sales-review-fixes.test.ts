import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { createProductSpec } from "@/modules/catalog/products/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { salesRemaining, salesTransform } from "@/modules/sales/documents/transform";
import { adminContext } from "../helpers/context";
import { ensureFiscalVatRules } from "../helpers/fixtures";

// Findings of the final review of lot B: each test reproduces one finding.
type R = { ok: boolean; error?: { code: string; messageKey?: string } };
const msg = (r: R) => (r.ok ? "OK" : r.error!.messageKey);
const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};
type T = keyof typeof salesSpecs;

let A: Awaited<ReturnType<typeof adminContext>>;
let customer: string, other: string, product: string;

const line = (quantity = "10") => ({ productId: product, description: "Ciment 35 kg", unit: "UNIT", quantity, unitPriceHt: "80", discountPercent: "0", vatCode: "VAT_20" });
const draft = async (type: T, lines: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  dataOf(await runAction(salesSpecs[type].createDraft, A.ctx, { customerId: customer, date: "2026-12-22", paymentMode: "VIREMENT", lines, ...extra })).id;
const validate = (type: T, id: string) => runAction(salesWorkflow[type].validate, A.ctx, { id });
const validated = async (type: T, lines: Record<string, unknown>[]) => {
  const id = await draft(type, lines);
  dataOf(await validate(type, id));
  return id;
};
const get = async (type: T, id: string) => dataOf(await runAction(salesSpecs[type].get, A.ctx, { id }));
const transform = async (target: Exclude<T, "QUOTE">, sourceId: string, lines?: { sourceLineId: string; quantity: string }[]) =>
  dataOf(await runAction(salesTransform[target], A.ctx, { sourceId, ...(lines ? { lines } : {}) })).id;
const toUpdate = (d: Awaited<ReturnType<typeof get>>) => ({
  id: d.id, customerId: d.customerId, date: "2026-12-22", paymentMode: "VIREMENT",
  lines: d.lines.map((l) => ({ productId: l.productId, description: l.description, unit: l.unit, quantity: l.quantity, unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent, vatCode: l.vatCode, sourceLineId: l.sourceLineId })),
});

/** Order of 10 → delivery of 10 validated. */
async function orderAndDelivery() {
  const o = await validated("SALES_ORDER", [line()]);
  const dl = await transform("DELIVERY", o);
  dataOf(await validate("DELIVERY", dl));
  return { o, dl };
}

beforeAll(async () => {
  await ensureFiscalVatRules();
  A = await adminContext();
  await platformDb.companyProfile.update({ where: { tenantId: A.tenantId }, data: { ifNumber: "12345678", tpNumber: "25789654" } });
  customer = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Chantier Revue", billingAddress: "12 rue Atlas", billingCity: "Casablanca" })).id;
  other = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Autre Client", billingAddress: "3 bd Anfa", billingCity: "Rabat" })).id;
  product = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "CIM-RV", name: "Ciment 35 kg", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "80" })).id;
});

describe("relecture finale du lot B", () => {
  it("C1 : un bon de livraison facturé ne peut plus être annulé (sinon la commande serait refacturée)", async () => {
    const { o, dl } = await orderAndDelivery();
    dataOf(await validate("INVOICE", await transform("INVOICE", dl)));
    expect(msg(await runAction(salesWorkflow.DELIVERY.cancel!, A.ctx, { id: dl }))).toBe("errors.document_has_derived");
    const rest = dataOf(await runAction(salesRemaining.SALES_ORDER, A.ctx, { id: o }));
    expect(rest.lines[0].remaining.INVOICE).toBe("0");
  });

  it("C1 : une commande livrée ne peut plus être annulée ; une commande sans suite validée, si", async () => {
    const { o } = await orderAndDelivery();
    expect(msg(await runAction(salesWorkflow.SALES_ORDER.cancel!, A.ctx, { id: o }))).toBe("errors.document_has_derived");
    const free = await validated("SALES_ORDER", [line()]);
    await transform("DELIVERY", free); // brouillon seulement
    expect(msg(await runAction(salesWorkflow.SALES_ORDER.cancel!, A.ctx, { id: free }))).toBe("OK");
  });

  it("I1 : facture depuis la commande et facture depuis sa livraison validées en même temps → une seule passe", async () => {
    for (let i = 0; i < 6; i++) {
      const { o, dl } = await orderAndDelivery();
      const a = await transform("INVOICE", o);
      const b = await transform("INVOICE", dl);
      const results = await Promise.all([validate("INVOICE", a), validate("INVOICE", b)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.map(msg)).toContain("errors.quantity_exceeds_remaining");
    }
  });

  it("I2 : le client d'un document issu d'un autre ne se change pas (avoir compris)", async () => {
    const inv = await validated("INVOICE", [line()]);
    const cn = await transform("CREDIT_NOTE", inv);
    dataOf(await runAction(salesSpecs.CREDIT_NOTE.updateDraft, A.ctx, { ...toUpdate(await get("CREDIT_NOTE", cn)), customerId: other }));
    expect((await get("CREDIT_NOTE", cn)).customerId).toBe(customer);
    // Même modifié hors de l'application, la validation le refuse.
    await platformDb.salesDocument.update({ where: { id: cn }, data: { customerId: other } });
    expect(msg(await validate("CREDIT_NOTE", cn))).toBe("errors.customer_must_match_source");
  });

  it("I3 : un lien de ligne est ignoré sur un document saisi sans origine", async () => {
    const o = await validated("SALES_ORDER", [line()]);
    const [ol] = (await get("SALES_ORDER", o)).lines;
    const inv = await draft("INVOICE", [{ ...line("500"), sourceLineId: ol.id }]);
    expect((await get("INVOICE", inv)).lines[0].sourceLineId).toBeNull();
    dataOf(await validate("INVOICE", inv));
    const rest = dataOf(await runAction(salesRemaining.SALES_ORDER, A.ctx, { id: o }));
    expect(rest.lines[0].remaining.INVOICE).toBe("10");
  });

  it("I3 : un lien vers une ligne étrangère au document d'origine est refusé", async () => {
    const o = await validated("SALES_ORDER", [line()]);
    const o2 = await validated("SALES_ORDER", [line()]);
    const [foreign] = (await get("SALES_ORDER", o2)).lines;
    const inv = await transform("INVOICE", o);
    const u = toUpdate(await get("INVOICE", inv));
    u.lines[0].sourceLineId = foreign.id;
    expect(msg(await runAction(salesSpecs.INVOICE.updateDraft, A.ctx, u))).toBe("errors.source_line_invalid");
  });

  it("I4 : une facture sans mode de paiement ou client sans adresse n'est pas validée (CGI art. 145-III-4° et 7°)", async () => {
    const noMode = await draft("INVOICE", [line()], { paymentMode: undefined });
    expect(msg(await validate("INVOICE", noMode))).toBe("errors.payment_mode_required");
    const bare = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Sans Adresse" })).id;
    const noAddress = await draft("INVOICE", [line()], { customerId: bare });
    expect(msg(await validate("INVOICE", noAddress))).toBe("errors.customer_address_required");
  });

  it("espèces : mode refusé au-delà de 5 000 DH TTC (CGI art. 11-II et 106-II), accepté jusqu'à 5 000 DH", async () => {
    const over = await draft("INVOICE", [line("60")], { paymentMode: "ESPECES" }); // 4 800 HT → 5 760 TTC
    expect(msg(await validate("INVOICE", over))).toBe("errors.cash_mode_over_limit");
    const mixed = await draft("SALES_ORDER", [line("60")], { paymentMode: "ESPECES_CARTE" });
    expect(msg(await validate("SALES_ORDER", mixed))).toBe("errors.cash_mode_over_limit");
    const under = await draft("INVOICE", [line("52")], { paymentMode: "ESPECES" }); // 4 160 HT → 4 992 TTC
    expect(msg(await validate("INVOICE", under))).toBe("OK");
    const cheque = await draft("INVOICE", [line("60")], { paymentMode: "CHEQUE" });
    expect(msg(await validate("INVOICE", cheque))).toBe("OK");
  });
});
