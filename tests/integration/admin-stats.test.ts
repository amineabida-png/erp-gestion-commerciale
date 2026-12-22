import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { getPlatformStats, signupSeries } from "@/platform/admin/stats";
import { platformDb } from "@/platform/admin/db";
import { createUserFixture } from "../helpers/fixtures";

const day = 86_400_000;

async function tenantOn(planId: string, data: { status?: "TRIAL" | "ACTIVE"; trialEndsAt?: Date }) {
  const s = randomUUID().slice(0, 8);
  return platformDb.tenant.create({ data: { name: `Stats ${s}`, slug: `stats-${s}`, planId, ...data } });
}

describe("statistiques de la plateforme", () => {
  it("sans aucune donnée (date antérieure à toute donnée) : tous les compteurs à zéro et 12 mois à zéro", async () => {
    const s = await getPlatformStats(new Date("2000-01-15T12:00:00Z"));
    expect(s.tenantsByStatus).toEqual({ TRIAL: 0, ACTIVE: 0, READ_ONLY: 0, SUSPENDED: 0 });
    expect([s.mrrHt, s.collectedThisMonth, s.pendingVouchers].map((d) => d.toFixed(2))).toEqual(["0.00", "0.00", "0.00"]);
    expect(s.lifetime.sold).toBe(0);
    expect(s.activeUsers30d).toBe(0);
    expect(s.signupsByMonth).toHaveLength(12);
    expect(s.signupsByMonth[0]).toEqual({ month: "1999-02", count: 0 });
    expect(s.signupsByMonth[11]).toEqual({ month: "2000-01", count: 0 });
    expect(s.signupsByMonth.every((m) => m.count === 0)).toBe(true);
  });

  it("série des inscriptions : mois vides à zéro", () => {
    expect(signupSeries([{ month: "2026-11", count: 2 }], new Date("2026-12-21T12:00:00Z")).slice(-3)).toEqual([
      { month: "2026-10", count: 0 }, { month: "2026-11", count: 2 }, { month: "2026-12", count: 0 },
    ]);
  });

  it("jeu de données connu : valeurs exactes (écarts mesurés avant/après)", async () => {
    const now = new Date();
    const before = await getPlatformStats(now);
    const s6 = randomUUID().slice(0, 6).toUpperCase();
    const monthly = await platformDb.plan.create({ data: { code: `SM_${s6}`, name: { fr: "M" }, limits: {}, modules: [], priceMad: "99.00", period: "MONTH" } });
    const yearly = await platformDb.plan.create({ data: { code: `SY_${s6}`, name: { fr: "A" }, limits: {}, modules: [], priceMad: "990.00", period: "YEAR" } });
    const life = await platformDb.plan.create({ data: { code: `SL_${s6}`, name: { fr: "V" }, limits: {}, modules: [], priceMad: "3990.00", period: "LIFETIME" } });
    const a = await tenantOn(monthly.id, { status: "ACTIVE" });
    await tenantOn(yearly.id, { status: "ACTIVE" });
    const l = await tenantOn(life.id, { status: "ACTIVE" });
    await tenantOn(monthly.id, { status: "TRIAL", trialEndsAt: new Date(now.getTime() + 5 * day) });
    await tenantOn(monthly.id, { status: "TRIAL", trialEndsAt: new Date(now.getTime() - day) });
    const voucher = (tenantId: string, planId: string, amount: string, period: "MONTH" | "LIFETIME", paid: boolean) => platformDb.paymentVoucher.create({
      data: { tenantId, planId, number: `T-${randomUUID().slice(0, 12)}`, planCode: "X", planName: { fr: "X" }, period, reason: "R", clientName: "C", amountMad: amount,
        status: paid ? "PAID" : "PENDING", paidAt: paid ? new Date(now.getTime() - 60_000) : null },
    });
    await voucher(a.id, monthly.id, "99.00", "MONTH", true);
    await voucher(l.id, life.id, "3990.00", "LIFETIME", true);
    await voucher(a.id, monthly.id, "99.00", "MONTH", false);
    const user = await createUserFixture();
    await platformDb.session.create({ data: { userId: user.id, token: randomUUID(), expiresAt: new Date(now.getTime() + day) } });

    const after = await getPlatformStats(new Date());
    const delta = (k: "TRIAL" | "ACTIVE" | "READ_ONLY" | "SUSPENDED") => after.tenantsByStatus[k] - before.tenantsByStatus[k];
    expect([delta("TRIAL"), delta("ACTIVE"), delta("READ_ONLY"), delta("SUSPENDED")]).toEqual([1, 3, 1, 0]);
    // 99 par mois + 990 / 12 = 181.50 ; la formule à vie ne compte pas dans le revenu mensuel.
    expect(after.mrrHt.minus(before.mrrHt).toFixed(2)).toBe("181.50");
    expect(after.collectedThisMonth.minus(before.collectedThisMonth).toFixed(2)).toBe("4089.00");
    expect(after.pendingVouchers.minus(before.pendingVouchers).toFixed(2)).toBe("99.00");
    expect(after.lifetime.sold - before.lifetime.sold).toBe(1);
    expect(after.activeUsers30d - before.activeUsers30d).toBe(1);
    expect(after.signupsByMonth[11].count - before.signupsByMonth[11].count).toBe(5);
  });
});
