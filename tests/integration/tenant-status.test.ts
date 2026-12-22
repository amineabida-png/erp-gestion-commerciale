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

  it("abonnement arrivé à échéance : le compte reste actif tant que le Super Admin ne le désactive pas", async () => {
    const { tenantId, ctx } = await adminContext();
    await platformDb.tenant.update({ where: { id: tenantId }, data: { status: "ACTIVE", trialEndsAt: null, paidUntil: new Date(Date.now() - 86_400_000) } });
    const c = await reload(ctx);
    expect([c.tenantStatus, c.statusReason]).toEqual(["ACTIVE", null]);
  });
});
