import { beforeAll, describe, expect, it } from "vitest";
import { createTenantWithOwner, SignupError } from "@/platform/tenancy/signup";
import { platformDb } from "@/platform/admin/db";
import { DEFAULT_ROLES } from "@/platform/permissions/default-roles";
import { ensureStarterPlan, signupInput } from "../helpers/fixtures";

beforeAll(async () => {
  await ensureStarterPlan();
});

describe("createTenantWithOwner", () => {
  it("crée tenant, profil, 12 rôles, membership admin, exercice, séquences et modules", async () => {
    const input = signupInput();
    const { tenantId, userId } = await createTenantWithOwner(input);

    const tenant = await platformDb.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
    expect(tenant.status).toBe("TRIAL");
    expect(tenant.plan.code).toBe("MENSUELLE");
    expect(tenant.trialEndsAt!.getTime()).toBeGreaterThan(Date.now() + 9 * 86_400_000); // essai de 10 jours
    expect(tenant.trialEndsAt!.getTime()).toBeLessThanOrEqual(Date.now() + 10 * 86_400_000);

    const profile = await platformDb.companyProfile.findUniqueOrThrow({ where: { tenantId } });
    expect(profile.ice).toBe("001525362000088");
    expect(profile.legalName).toBe(input.legalName);

    const roles = await platformDb.role.findMany({ where: { tenantId } });
    expect(roles).toHaveLength(DEFAULT_ROLES.length);

    const membership = await platformDb.membership.findFirstOrThrow({ where: { tenantId, userId }, include: { role: true } });
    expect(membership.role.key).toBe("admin");
    expect(membership.status).toBe("ACTIVE");

    const fy = await platformDb.fiscalYear.findMany({ where: { tenantId } });
    expect(fy).toHaveLength(1);
    expect(await platformDb.documentSequence.count({ where: { tenantId } })).toBe(16);
    const modules = await platformDb.tenantModule.findMany({ where: { tenantId } });
    expect(modules.map((m) => m.moduleKey).sort()).toEqual(["accounting", "cash", "catalog", "crm", "expenses", "inventory", "purchases", "sales"]);

    const account = await platformDb.account.findFirstOrThrow({ where: { userId } });
    expect(account.providerId).toBe("credential");
    expect(account.password).not.toContain(input.password);
  });

  it("l'échec d'une étape annule tout (ICE invalide → aucune ligne créée)", async () => {
    const input = signupInput({ ice: "12345" });
    await expect(createTenantWithOwner(input)).rejects.toBeInstanceOf(SignupError);
    expect(await platformDb.user.count({ where: { email: input.email } })).toBe(0);
    expect(await platformDb.tenant.count({ where: { name: input.legalName } })).toBe(0);
  });

  it("un email déjà utilisé est refusé sans rien créer", async () => {
    const input = signupInput();
    await createTenantWithOwner(input);
    const again = signupInput({ email: input.email });
    await expect(createTenantWithOwner(again)).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
    expect(await platformDb.companyProfile.count({ where: { legalName: again.legalName } })).toBe(0);
  });
});
