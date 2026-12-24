import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { getActivitySettingSpec, updateActivitySettingSpec } from "@/modules/settings/company/activity";
import { getSalesReportSpec } from "@/modules/reports/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, salesCompany, validatedInvoice } from "../helpers/sales";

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
