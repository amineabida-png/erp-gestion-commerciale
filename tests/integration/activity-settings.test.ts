import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { getActivitySettingSpec, updateActivitySettingSpec } from "@/modules/settings/company/activity";
import { getSalesReportSpec } from "@/modules/reports/specs";
import { createSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { purchaseSpecs } from "@/modules/purchases/documents/specs";
import { purchaseWorkflow } from "@/modules/purchases/documents/validate";
import { purchaseTransform } from "@/modules/purchases/documents/transform";
import { memberContext } from "../helpers/context";
import { code, dataOf, salesCompany, validatedDelivery, validatedInvoice } from "../helpers/sales";

// Paramètre de l'entreprise (décision du propriétaire, 24/12/2026) : type d'activité (services ou autre) et gestion
// avec ou sans stock, au choix de l'utilisateur.
let A: Awaited<ReturnType<typeof salesCompany>>;
const TODAY = casablancaToday().toISOString().slice(0, 10);

beforeAll(async () => { A = await salesCompany(); });

describe("activité de l'entreprise", () => {
  it("par défaut : activité non renseignée, avec stock (module activé)", async () => {
    expect(dataOf(await runAction(getActivitySettingSpec, A.ctx, {}))).toMatchObject({ activity: null, withStock: true, stockInPlan: true });
  });

  it("société de services sans stock : le module stock est coupé, le rapport ne montre plus de marge trompeuse", async () => {
    await validatedInvoice(A.ctx, A.customer, A.product);
    // Comme à l'inscription : le module « pos » (non implémenté comme module) est actif et ne doit pas bloquer.
    await platformDb.tenantModule.upsert({ where: { tenantId_moduleKey: { tenantId: A.tenantId, moduleKey: "pos" } }, update: { enabled: true }, create: { tenantId: A.tenantId, moduleKey: "pos", enabled: true } });
    dataOf(await runAction(updateActivitySettingSpec, A.ctx, { activity: "SERVICES", withStock: false }));
    expect(dataOf(await runAction(getActivitySettingSpec, A.ctx, {}))).toMatchObject({ activity: "SERVICES", withStock: false });
    const mod = await platformDb.tenantModule.findUnique({ where: { tenantId_moduleKey: { tenantId: A.tenantId, moduleKey: "inventory" } } });
    expect(mod?.enabled).toBe(false);
    // Un bon de livraison reste possible sans stock (société de services) : validé, il ne sort aucune quantité.
    const bl = await validatedDelivery(A.ctx, A.customer, A.product, "3");
    dataOf(bl.res);
    expect(await platformDb.stockMove.count({ where: { tenantId: A.tenantId, kind: "DELIVERY_OUT" } })).toBe(0);
    // De même pour une réception fournisseur : validée sans stock, elle n'entre aucune quantité.
    const supplierId = dataOf(await runAction(createSupplierSpec, A.ctx, { name: "Fournisseur spécimen SARL", ice: "001525362000088", city: "Casablanca", paymentTermDays: "60" })).id;
    const order = dataOf(await runAction(purchaseSpecs.ORDER.createDraft, A.ctx, { supplierId, date: TODAY, lines: [{ productId: A.product, description: "Article spécimen", unit: "UNIT", quantity: "2", unitPriceHt: "50", discountPercent: "0", vatCode: "VAT_20" }] })).id;
    dataOf(await runAction(purchaseWorkflow.ORDER.validate, A.ctx, { id: order }));
    const receipt = dataOf(await runAction(purchaseTransform.RECEIPT, A.ctx, { sourceId: order })).id;
    dataOf(await runAction(purchaseWorkflow.RECEIPT.validate, A.ctx, { id: receipt }));
    expect(await platformDb.stockMove.count({ where: { tenantId: A.tenantId, kind: "RECEIPT" } })).toBe(0);
    const r = dataOf(await runAction(getSalesReportSpec, A.ctx, { from: TODAY, to: TODAY, by: "customer" }));
    expect([r.showMargin, r.noStock, r.uncostedProducts, r.total.cost]).toEqual([false, true, 0, null]);
    expect(r.total.ht).toBe("800.00");
    const audit = await platformDb.auditLog.findFirst({ where: { tenantId: A.tenantId, action: "company.activity_update" }, orderBy: { at: "desc" } });
    expect(audit?.after).toMatchObject({ activity: "SERVICES", withStock: false });
    // Retour avec stock : le module revient, les données de stock n'ont pas été supprimées.
    dataOf(await runAction(updateActivitySettingSpec, A.ctx, { activity: "COMMERCE", withStock: "on" }));
    expect(dataOf(await runAction(getActivitySettingSpec, A.ctx, {}))).toMatchObject({ activity: "COMMERCE", withStock: true });
  });

  it("valeur inconnue refusée ; sans droit sur les paramètres, refusé", async () => {
    const bad = await runAction(updateActivitySettingSpec, A.ctx, { activity: "BANQUE", withStock: "on" });
    expect(bad.ok ? null : bad.error.fieldErrors?.activity).toBeTruthy();
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(updateActivitySettingSpec, rep.ctx, { activity: "SERVICES", withStock: false }))).toBe("FORBIDDEN");
  });
});
