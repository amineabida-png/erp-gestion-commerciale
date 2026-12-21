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

async function invoice(tenantId: string, o: { issuedAt: Date; dueAt: Date; ttc: string; status?: "ISSUED" | "PAID" }) {
  return platformDb.subscriptionInvoice.create({
    data: {
      tenantId, number: `TST-${randomUUID().slice(0, 12)}`, kind: "INVOICE", planCode: "X", planName: { fr: "X" },
      periodStart: o.issuedAt, periodEnd: new Date(o.issuedAt.getTime() + 30 * day), issuedAt: o.issuedAt, dueAt: o.dueAt,
      amountHt: "0", vatRate: "20", vatAmount: "0", amountTtc: o.ttc, vatRuleStatus: "UNVERIFIED", issuer: {}, customer: {}, status: o.status ?? "ISSUED",
      paidAt: o.status === "PAID" ? o.issuedAt : null,
    },
  });
}

describe("statistiques de la plateforme", () => {
  it("sans aucune donnée (date antérieure à toute donnée) : tous les compteurs à zéro et 12 mois à zéro", async () => {
    const s = await getPlatformStats(new Date("2000-01-15T12:00:00Z"));
    expect(s.tenantsByStatus).toEqual({ TRIAL: 0, ACTIVE: 0, READ_ONLY: 0, SUSPENDED: 0 });
    expect([s.mrrHt, s.invoicedThisMonthTtc, s.collectedThisMonth, s.overdueTtc].map((d) => d.toFixed(2))).toEqual(["0.00", "0.00", "0.00", "0.00"]);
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
    const plan = await platformDb.plan.create({
      data: { code: `ST_${randomUUID().slice(0, 6).toUpperCase()}`, name: { fr: "Stats" }, limits: {}, modules: [], priceMonthlyMad: "100.00" },
    });
    const active = await tenantOn(plan.id, { status: "ACTIVE" });
    const overdue = await tenantOn(plan.id, { status: "ACTIVE" });
    await tenantOn(plan.id, { status: "TRIAL", trialEndsAt: new Date(now.getTime() + 10 * day) });
    const paid = await invoice(active.id, { issuedAt: new Date(now.getTime() - 60_000), dueAt: new Date(now.getTime() + 15 * day), ttc: "120.00", status: "PAID" });
    await platformDb.subscriptionPayment.create({
      data: { tenantId: active.id, invoiceId: paid.id, method: "TRANSFER", reference: "VIR-S", paidOn: now, amount: "120.00", status: "VALIDATED", decidedAt: new Date(now.getTime() - 30_000) },
    });
    await invoice(overdue.id, { issuedAt: new Date(now.getTime() - 40 * day), dueAt: new Date(now.getTime() - 20 * day), ttc: "240.00" });
    const user = await createUserFixture();
    await platformDb.session.create({ data: { userId: user.id, token: randomUUID(), expiresAt: new Date(now.getTime() + day) } });

    const after = await getPlatformStats(new Date());
    const delta = (k: "TRIAL" | "ACTIVE" | "READ_ONLY" | "SUSPENDED") => after.tenantsByStatus[k] - before.tenantsByStatus[k];
    expect([delta("TRIAL"), delta("ACTIVE"), delta("READ_ONLY"), delta("SUSPENDED")]).toEqual([1, 1, 1, 0]);
    expect(after.mrrHt.minus(before.mrrHt).toFixed(2)).toBe("100.00");
    expect(after.invoicedThisMonthTtc.minus(before.invoicedThisMonthTtc).toFixed(2)).toBe("120.00");
    expect(after.collectedThisMonth.minus(before.collectedThisMonth).toFixed(2)).toBe("120.00");
    expect(after.overdueTtc.minus(before.overdueTtc).toFixed(2)).toBe("240.00");
    expect(after.activeUsers30d - before.activeUsers30d).toBe(1);
    expect(after.signupsByMonth[11].count - before.signupsByMonth[11].count).toBe(3);
  });
});
