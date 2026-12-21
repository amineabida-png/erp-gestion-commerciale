import { describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { createBranchSpec } from "@/modules/settings/branches/specs";
import { getCompanyProfileSpec } from "@/modules/settings/company/specs";
import { resolveContext } from "@/platform/auth/context";
import { platformDb } from "@/platform/admin/db";
import { adminContext } from "../helpers/context";

const reload = (ctx: { userId: string; tenantId: string }) =>
  resolveContext({ userId: ctx.userId, activeTenantId: ctx.tenantId, ip: null, userAgent: null, locale: "fr" });

describe("statut effectif appliqué aux actions", () => {
  it("essai expiré : les lectures passent, les écritures sont refusées (READ_ONLY)", async () => {
    const { tenantId, ctx } = await adminContext();
    await platformDb.tenant.update({ where: { id: tenantId }, data: { status: "TRIAL", trialEndsAt: new Date(Date.now() - 1000) } });
    const expired = await reload(ctx);
    expect(expired.tenantStatus).toBe("READ_ONLY");
    expect(expired.statusReason).toBe("trial_expired");
    expect((await runAction(getCompanyProfileSpec, expired, {})).ok).toBe(true);
    const res = await runAction(createBranchSpec, expired, { code: "EXP", name: "Essai expiré" });
    expect(res.ok ? "OK" : res.error.code).toBe("READ_ONLY");
  });

  it("facture impayée au-delà de la grâce : READ_ONLY avec le motif invoice_overdue", async () => {
    const { tenantId, ctx } = await adminContext();
    await platformDb.tenant.update({ where: { id: tenantId }, data: { status: "ACTIVE", trialEndsAt: null } });
    await platformDb.subscriptionInvoice.create({
      data: {
        tenantId, number: `OVD-${tenantId.slice(0, 8)}`, kind: "INVOICE", planCode: "STARTER", planName: { fr: "Starter" },
        periodStart: new Date("2026-10-01"), periodEnd: new Date("2026-11-01"), issuedAt: new Date("2026-10-01"),
        dueAt: new Date(Date.now() - 30 * 86_400_000), amountHt: "100.00", vatRate: "20.00", vatAmount: "20.00", amountTtc: "120.00",
        vatRuleStatus: "UNVERIFIED", issuer: {}, customer: {},
      },
    });
    const overdue = await reload(ctx);
    expect([overdue.tenantStatus, overdue.statusReason]).toEqual(["READ_ONLY", "invoice_overdue"]);
  });
});
