import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { appDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { iceSchema } from "@/lib/morocco/identifiers";
import { DEFAULT_ROLES, resolveRolePermissions } from "@/platform/permissions/default-roles";
import { seedDefaultSequences } from "@/platform/sequences/sequences";
import { Prisma } from "@/generated/prisma/client";

export const PASSWORD_MIN_LENGTH = 10;
export const TRIAL_DAYS = 30;

export const signupSchema = z.object({
  legalName: z.string().trim().min(2, { message: "errors.required" }).max(200),
  ice: iceSchema,
  city: z.string().trim().min(2, { message: "errors.required" }).max(100),
  ownerName: z.string().trim().min(2, { message: "errors.required" }).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email({ message: "errors.email" })),
  password: z.string().min(PASSWORD_MIN_LENGTH, { message: "errors.password_min" }).max(128),
  locale: z.enum(["fr", "ar", "en"]).default("fr"),
});
export type SignupInput = z.input<typeof signupSchema>;

export class SignupError extends Error {
  constructor(
    public code: "VALIDATION" | "EMAIL_TAKEN" | "NO_PLAN",
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(code);
  }
}

function slugify(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${base || "entreprise"}-${randomUUID().slice(0, 6)}`;
}

function currentYearInCasablanca(): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Casablanca", year: "numeric" }).format(new Date()));
}

/**
 * Creates a company space and its owner in ONE transaction: user + credential account,
 * tenant (Starter, 30-day trial), company profile, settings, the 12 default roles,
 * the admin membership, the current fiscal year, its sequences and the plan's modules.
 */
export async function createTenantWithOwner(raw: SignupInput): Promise<{ tenantId: string; userId: string }> {
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SignupError("VALIDATION", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  }
  const input = parsed.data;

  const plan = await appDb.plan.findUnique({ where: { code: "STARTER" } });
  if (!plan || !plan.active) throw new SignupError("NO_PLAN");

  const tenantId = randomUUID();
  let userId: string = randomUUID();
  const passwordHash = await hashPassword(input.password);
  const year = currentYearInCasablanca();

  try {
    await withTenant({ tenantId, userId }, async (tx) => {
      // A person invited by another company (user row without any credential) may still create
      // their own company: the row is reused instead of failing with EMAIL_TAKEN.
      const existing = await tx.user.findUnique({ where: { email: input.email }, include: { accounts: { where: { providerId: "credential" }, select: { id: true } } } });
      if (existing && existing.accounts.length === 0) {
        userId = existing.id;
        await tx.user.update({ where: { id: userId }, data: { name: input.ownerName, locale: input.locale } });
      } else {
        await tx.user.create({ data: { id: userId, name: input.ownerName, email: input.email, locale: input.locale } });
      }
      await tx.account.create({
        data: { userId, accountId: userId, providerId: "credential", password: passwordHash },
      });
      await tx.tenant.create({
        data: {
          id: tenantId,
          name: input.legalName,
          slug: slugify(input.legalName),
          planId: plan.id,
          status: "TRIAL",
          trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000),
        },
      });
      await tx.companyProfile.create({
        data: { tenantId, legalName: input.legalName, ice: input.ice, city: input.city, email: input.email },
      });
      await tx.tenantSettings.create({ data: { tenantId, defaultLocale: input.locale } });

      let adminRoleId = "";
      for (const def of DEFAULT_ROLES) {
        const role = await tx.role.create({ data: { tenantId, key: def.key, name: def.name, system: true } });
        await tx.rolePermission.createMany({
          data: resolveRolePermissions(def).map((permission) => ({ tenantId, roleId: role.id, permission })),
        });
        if (def.key === "admin") adminRoleId = role.id;
      }
      await tx.membership.create({ data: { tenantId, userId, roleId: adminRoleId, status: "ACTIVE" } });

      const fy = await tx.fiscalYear.create({
        data: {
          tenantId,
          code: String(year),
          startDate: new Date(`${year}-01-01T00:00:00Z`),
          endDate: new Date(`${year}-12-31T00:00:00Z`),
        },
      });
      await seedDefaultSequences(tx, tenantId, fy.id);
      await tx.tenantModule.createMany({
        data: plan.modules.map((moduleKey) => ({ tenantId, moduleKey, enabled: true })),
      });
      await tx.auditLog.create({
        data: { tenantId, userId, action: "tenant.signup", entity: "tenant", entityId: tenantId },
      });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new SignupError("EMAIL_TAKEN", { email: ["errors.email_taken"] });
    }
    throw e;
  }
  return { tenantId, userId };
}
