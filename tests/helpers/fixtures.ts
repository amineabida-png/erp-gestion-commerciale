import { randomUUID } from "node:crypto";
import { platformDb } from "@/platform/admin/db";
import type { SignupInput } from "@/platform/tenancy/signup";

// Test fixtures are written with the platform role (BYPASSRLS), never with erp_app,
// so that the code under test is the only thing exercising the RLS policies.
export async function ensureTestPlan() {
  return platformDb.plan.upsert({
    where: { code: "TEST" },
    update: {},
    create: {
      code: "TEST",
      name: { fr: "Test", ar: "Test", en: "Test" },
      limits: { maxUsers: null, maxBranches: null, maxWarehouses: null },
      modules: [],
      priceMonthlyMad: "0",
    },
  });
}

export async function createTenantFixture(label: string) {
  const plan = await ensureTestPlan();
  const suffix = randomUUID().slice(0, 8);
  const tenant = await platformDb.tenant.create({
    data: { name: `${label} ${suffix}`, slug: `${label.toLowerCase()}-${suffix}`, planId: plan.id },
  });
  const branch = await platformDb.branch.create({
    data: { tenantId: tenant.id, code: "SIEGE", name: `Siège ${label}` },
  });
  return { tenant, branch };
}

export async function createUserFixture(email = `u-${randomUUID().slice(0, 8)}@test.ma`) {
  return platformDb.user.create({ data: { name: email, email } });
}

export async function ensureStarterPlan() {
  return platformDb.plan.upsert({
    where: { code: "STARTER" },
    update: {},
    create: {
      code: "STARTER",
      name: { fr: "Starter", ar: "Starter", en: "Starter" },
      limits: { maxUsers: 3, maxBranches: 1, maxWarehouses: 1 },
      modules: ["crm", "catalog", "sales", "cash", "inventory"],
      priceMonthlyMad: "0",
    },
  });
}

export function signupInput(overrides: Partial<SignupInput> = {}): SignupInput {
  const suffix = randomUUID().slice(0, 8);
  return {
    legalName: `Atlas Distribution ${suffix}`,
    ice: "001525362000088",
    city: "Casablanca",
    ownerName: "Propriétaire Test",
    email: `owner-${suffix}@test.ma`,
    password: "MotDePasse-Solide-2026",
    locale: "fr" as const,
    ...overrides,
  };
}
