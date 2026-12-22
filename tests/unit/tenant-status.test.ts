import { describe, expect, it } from "vitest";
import { effectiveTenantStatus } from "@/platform/tenancy/status";

const day = 86_400_000;
const now = new Date("2027-03-10T12:00:00Z");

describe("statut effectif d'une entreprise", () => {
  it("essai en cours jusqu'à la dernière seconde, lecture seule ensuite", () => {
    const t = { status: "TRIAL" as const, oldestUnpaidDueAt: null };
    expect(effectiveTenantStatus({ ...t, trialEndsAt: new Date(now.getTime() + 1000) }, now, 7)).toEqual({ status: "TRIAL", reason: null });
    expect(effectiveTenantStatus({ ...t, trialEndsAt: now }, now, 7)).toEqual({ status: "READ_ONLY", reason: "trial_expired" });
  });

  it("facture impayée : active pendant l'échéance et le délai de grâce, lecture seule après", () => {
    const t = { status: "ACTIVE" as const, trialEndsAt: null };
    expect(effectiveTenantStatus({ ...t, oldestUnpaidDueAt: new Date(now.getTime() - 7 * day + 1000) }, now, 7)).toEqual({ status: "ACTIVE", reason: null });
    expect(effectiveTenantStatus({ ...t, oldestUnpaidDueAt: new Date(now.getTime() - 7 * day) }, now, 7)).toEqual({ status: "READ_ONLY", reason: "invoice_overdue" });
    expect(effectiveTenantStatus({ ...t, oldestUnpaidDueAt: new Date(now.getTime() - 1000) }, now, 0)).toEqual({ status: "READ_ONLY", reason: "invoice_overdue" });
  });

  it("une suspension l'emporte sur tout, une lecture seule posée à la main reste", () => {
    expect(effectiveTenantStatus({ status: "SUSPENDED", trialEndsAt: null, oldestUnpaidDueAt: new Date(0) }, now, 7)).toEqual({ status: "SUSPENDED", reason: "suspended" });
    expect(effectiveTenantStatus({ status: "READ_ONLY", trialEndsAt: null, oldestUnpaidDueAt: null }, now, 7)).toEqual({ status: "READ_ONLY", reason: null });
  });

  it("essai en cours mais facture déjà impayée au-delà de la grâce : lecture seule", () => {
    expect(effectiveTenantStatus({ status: "TRIAL", trialEndsAt: new Date(now.getTime() + day), oldestUnpaidDueAt: new Date(now.getTime() - 30 * day) }, now, 7))
      .toEqual({ status: "READ_ONLY", reason: "invoice_overdue" });
  });
});
