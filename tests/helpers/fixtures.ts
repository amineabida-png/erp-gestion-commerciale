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
      priceMad: "0",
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

/**
 * The signup offer in the test database. Its limits are deliberately small (3 users, 1 branch, 1 warehouse)
 * so the limit tests exercise the server-side checks; the real offers are unlimited (prisma/seed.ts).
 */
export async function ensureStarterPlan() {
  return platformDb.plan.upsert({
    where: { code: "MENSUELLE" },
    update: { modules: ["crm", "catalog", "sales", "cash", "inventory", "accounting", "purchases", "expenses"] },
    create: {
      code: "MENSUELLE",
      name: { fr: "Mensuelle", ar: "شهري", en: "Monthly" },
      limits: { maxUsers: 3, maxBranches: 1, maxWarehouses: 1 },
      modules: ["crm", "catalog", "sales", "cash", "inventory", "accounting", "purchases", "expenses"],
      priceMad: "0",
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

/** Loads the VAT rules of the fiscal referential seed (prisma/fiscal-seed-data.ts) into the test database. */
export async function ensureFiscalVatRules() {
  const { FISCAL_SEED } = await import("../../prisma/fiscal-seed-data");
  for (const r of FISCAL_SEED.vat) {
    const effectiveFrom = new Date(`${r.effectiveFrom}T00:00:00Z`);
    await platformDb.taxRule.upsert({
      where: { code_effectiveFrom: { code: r.code, effectiveFrom } },
      update: {},
      create: { ...r, effectiveFrom },
    });
  }
}

/** Loads the cash stamp rule of the fiscal referential seed (CGI art. 252-I-B, 0.25 %) into the test database. */
export async function ensureFiscalStampRules() {
  const { FISCAL_SEED } = await import("../../prisma/fiscal-seed-data");
  for (const r of FISCAL_SEED.stamp) {
    const effectiveFrom = new Date(`${r.effectiveFrom}T00:00:00Z`);
    await platformDb.stampDutyRule.upsert({ where: { code_effectiveFrom: { code: r.code, effectiveFrom } }, update: {}, create: { ...r, effectiveFrom } });
  }
}
