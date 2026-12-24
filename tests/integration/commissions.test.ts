import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { createCategorySpec } from "@/modules/catalog/categories/specs";
import { createProductSpec } from "@/modules/catalog/products/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { cancelPaymentSpec, createPaymentSpec } from "@/modules/sales/payments/specs";
import {
  commissionStatementSpec, commissionsOverviewSpec, deleteCommissionRuleSpec, listCommissionRulesSpec, markCommissionPaidSpec,
  rateFor, saveCommissionRuleSpec, setSalesTargetSpec,
} from "@/modules/sales/commissions";
import Decimal from "decimal.js";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany, validatedCreditNote } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
let rep: Awaited<ReturnType<typeof memberContext>> & { membershipId: string };
let other: Awaited<ReturnType<typeof memberContext>> & { membershipId: string };
let customer: string, cement: string, tiles: string, tilesCat: string;
const TODAY = casablancaToday().toISOString().slice(0, 10);
const MONTH = TODAY.slice(0, 7);
const LAST_MONTH = (() => { const d = casablancaToday(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7); })();

async function invoice(lines: { productId: string; quantity: string; unitPriceHt: string }[], date = TODAY) {
  const id = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, {
    customerId: customer, date, paymentMode: "VIREMENT",
    lines: lines.map((l) => ({ ...l, description: "Article", unit: "UNIT", discountPercent: "0", vatCode: "VAT_20" })),
  })).id;
  dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id }));
  return id;
}
const pay = async (invoiceId: string, amount: string) =>
  dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: customer, date: TODAY, method: "VIREMENT", reference: `VIR-${amount}`, amount, allocations: [{ invoiceId, amount }] }));
const overview = async (ctx = A.ctx) => dataOf(await runAction(commissionsOverviewSpec, ctx, { month: MONTH }));

beforeAll(async () => {
  A = await salesCompany();
  const r = await memberContext(A.tenantId, "sales_rep");
  const o = await memberContext(A.tenantId, "sales_rep");
  rep = { ...r, membershipId: r.ctx.membershipId };
  other = { ...o, membershipId: o.ctx.membershipId };
  customer = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "COMPANY", name: "Bâtiment Souss SARL", ice: "002345678000091", billingAddress: "Zone industrielle", billingCity: "Agadir", salesRepId: rep.membershipId })).id;
  tilesCat = dataOf(await runAction(createCategorySpec, A.ctx, { code: "CARR", name: "Carrelage" })).id;
  cement = A.product;
  tiles = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "CAR-60", name: "Carreau 60×60", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "100", categoryId: tilesCat })).id;
});

describe("taux de commission", () => {
  it("priorité : commercial et famille, puis commercial, puis famille, sinon 0", () => {
    const rules = [
      { membershipId: "r1", categoryId: null, ratePercent: new Decimal(3) },
      { membershipId: "r1", categoryId: "c1", ratePercent: new Decimal(8) },
      { membershipId: null, categoryId: "c2", ratePercent: new Decimal(5) },
    ];
    expect(rateFor(rules, "r1", "c1").toString()).toBe("8");
    expect(rateFor(rules, "r1", "c2").toString()).toBe("3");
    expect(rateFor(rules, "r2", "c2").toString()).toBe("5");
    expect(rateFor(rules, "r2", null).toString()).toBe("0");
  });

  it("un taux par portée (remplacé si on le ressaisit) ; portée et taux contrôlés", async () => {
    dataOf(await runAction(saveCommissionRuleSpec, A.ctx, { membershipId: rep.membershipId, ratePercent: "4" }));
    dataOf(await runAction(saveCommissionRuleSpec, A.ctx, { membershipId: rep.membershipId, ratePercent: "5" }));
    dataOf(await runAction(saveCommissionRuleSpec, A.ctx, { membershipId: rep.membershipId, categoryId: tilesCat, ratePercent: "10" }));
    const tmp = dataOf(await runAction(saveCommissionRuleSpec, A.ctx, { categoryId: tilesCat, ratePercent: "2" })).id;
    dataOf(await runAction(deleteCommissionRuleSpec, A.ctx, { id: tmp }));
    const rules = dataOf(await runAction(listCommissionRulesSpec, A.ctx, {})).rules;
    expect(rules.map((r) => [r.category, r.ratePercent])).toEqual([[null, "5.00"], ["Carrelage", "10.00"]]);
    const none = await runAction(saveCommissionRuleSpec, A.ctx, { ratePercent: "5" });
    expect(none.ok ? null : none.error.fieldErrors?.membershipId).toEqual(["errors.commission_scope_required"]);
    expect(code(await runAction(saveCommissionRuleSpec, A.ctx, { membershipId: rep.membershipId, ratePercent: "120" }))).toBe("VALIDATION");
    expect(code(await runAction(saveCommissionRuleSpec, rep.ctx, { membershipId: rep.membershipId, ratePercent: "50" }))).toBe("FORBIDDEN");
  });
});

describe("commission sur l'encaissé", () => {
  let inv: string;
  it("facture : commercial du client figé ; commission sur la part encaissée, au taux de chaque famille", async () => {
    // 10 sacs × 80 = 800 HT (5 %) + 2 carreaux × 100 = 200 HT (10 %) → 1 000 HT, 1 200 TTC.
    inv = await invoice([{ productId: cement, quantity: "10", unitPriceHt: "80" }, { productId: tiles, quantity: "2", unitPriceHt: "100" }]);
    expect((await platformDb.salesDocument.findUniqueOrThrow({ where: { id: inv } })).salesRepId).toBe(rep.membershipId);
    await platformDb.customer.update({ where: { id: customer }, data: { salesRepId: other.membershipId } }); // changement après coup : sans effet
    await pay(inv, "600"); // moitié encaissée : 500 HT → 400 × 5 % + 100 × 10 % = 30
    const r = (await overview()).rows.find((x) => x.membershipId === rep.membershipId)!;
    expect(r).toMatchObject({ invoicedHt: "1000.00", collectedHt: "500.00", commission: "30.00", targetHt: null, achievement: null, payout: null });
  });

  it("objectif mensuel : taux de réalisation sur le CA facturé HT ; un avoir le réduit, pas la commission", async () => {
    dataOf(await runAction(setSalesTargetSpec, A.ctx, { membershipId: rep.membershipId, month: MONTH, amountHt: "4000" }));
    let r = (await overview()).rows.find((x) => x.membershipId === rep.membershipId)!;
    expect(r).toMatchObject({ targetHt: "4000.00", achievement: "25.0" });
    await platformDb.customer.update({ where: { id: customer }, data: { salesRepId: rep.membershipId } });
    const small = await invoice([{ productId: cement, quantity: "1", unitPriceHt: "80" }]);
    await validatedCreditNote(A.ctx, small);
    r = (await overview()).rows.find((x) => x.membershipId === rep.membershipId)!;
    expect(r).toMatchObject({ invoicedHt: "1000.00", commission: "30.00" });
  });

  it("encaissement annulé : déduit le mois de l'annulation ; relevé détaillé", async () => {
    const p = await pay(inv, "120"); // +100 HT → 80 × 5 % + 20 × 10 % = 6
    expect((await overview()).rows.find((x) => x.membershipId === rep.membershipId)!.commission).toBe("36.00");
    dataOf(await runAction(cancelPaymentSpec, A.ctx, { id: p.id, reason: "Chèque impayé" }));
    const st = dataOf(await runAction(commissionStatementSpec, A.ctx, { month: MONTH, membershipId: rep.membershipId }));
    expect(st.commission).toBe("30.00");
    expect(st.details.map((d) => [d.collectedTtc, d.commission, d.cancelled])).toEqual([["600.00", "30.00", false], ["120.00", "6.00", false], ["-120.00", "-6.00", true]]);
  });

  it("un commercial ne voit que ses chiffres ; il ne paie pas les commissions", async () => {
    const mine = await overview(rep.ctx);
    expect(mine.manage).toBe(false);
    expect(mine.rows.map((r) => r.membershipId)).toEqual([rep.membershipId]);
    expect(code(await runAction(commissionStatementSpec, rep.ctx, { month: MONTH, membershipId: other.membershipId }))).toBe("FORBIDDEN");
    expect(code(await runAction(markCommissionPaidSpec, rep.ctx, { membershipId: rep.membershipId, month: LAST_MONTH }))).toBe("FORBIDDEN");
  });

  it("marquer payée : mois terminé seulement, montant figé, une seule fois", async () => {
    expect(msg(await runAction(markCommissionPaidSpec, A.ctx, { membershipId: rep.membershipId, month: MONTH }))).toBe("errors.commission_period_not_ended");
    expect(msg(await runAction(markCommissionPaidSpec, A.ctx, { membershipId: rep.membershipId, month: LAST_MONTH }))).toBe("errors.commission_nothing_due");
    // Un mois terminé avec une commission : encaissement daté du mois dernier (exercice ouvert requis).
    const fy = await platformDb.fiscalYear.findFirst({ where: { tenantId: A.tenantId, startDate: { lte: new Date(`${LAST_MONTH}-01T00:00:00Z`) }, endDate: { gte: new Date(`${LAST_MONTH}-01T00:00:00Z`) } } });
    if (!fy) return; // janvier : le mois dernier appartient à un exercice non créé
    const old = await invoice([{ productId: cement, quantity: "1", unitPriceHt: "100" }], `${LAST_MONTH}-10`); // 100 HT, 120 TTC
    dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: customer, date: `${LAST_MONTH}-15`, method: "VIREMENT", reference: "VIR-OLD", amount: "120", allocations: [{ invoiceId: old, amount: "120" }] }));
    const paid = dataOf(await runAction(markCommissionPaidSpec, A.ctx, { membershipId: rep.membershipId, month: LAST_MONTH, reference: "Paie novembre" }));
    expect(paid.amount).toBe("5.00"); // 100 HT × 5 %
    expect(msg(await runAction(markCommissionPaidSpec, A.ctx, { membershipId: rep.membershipId, month: LAST_MONTH }))).toBe("errors.commission_already_paid");
    await expect(platformDb.commissionPayout.update({ where: { id: paid.id }, data: { amount: "1" } })).rejects.toThrow();
  });
});
