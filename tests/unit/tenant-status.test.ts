import { describe, expect, it } from "vitest";
import { effectiveTenantStatus } from "@/platform/tenancy/status";

const now = new Date("2027-03-10T12:00:00Z");

describe("statut effectif d'une entreprise", () => {
  it("essai en cours jusqu'à la dernière seconde, lecture seule ensuite", () => {
    expect(effectiveTenantStatus({ status: "TRIAL", trialEndsAt: new Date(now.getTime() + 1000) }, now)).toEqual({ status: "TRIAL", reason: null });
    expect(effectiveTenantStatus({ status: "TRIAL", trialEndsAt: now }, now)).toEqual({ status: "READ_ONLY", reason: "trial_expired" });
  });

  it("un compte actif le reste : la fin d'une période payée ne bloque rien (le Super Admin décide)", () => {
    expect(effectiveTenantStatus({ status: "ACTIVE", trialEndsAt: new Date(0) }, now)).toEqual({ status: "ACTIVE", reason: null });
  });

  it("une suspension l'emporte sur tout, une lecture seule posée à la main reste", () => {
    expect(effectiveTenantStatus({ status: "SUSPENDED", trialEndsAt: null }, now)).toEqual({ status: "SUSPENDED", reason: "suspended" });
    expect(effectiveTenantStatus({ status: "READ_ONLY", trialEndsAt: null }, now)).toEqual({ status: "READ_ONLY", reason: null });
  });
});
