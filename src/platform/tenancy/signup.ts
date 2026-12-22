import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { appDb } from "@/platform/db/client";
import { withTenant, type Tx } from "@/platform/db/tenant";
import { iceSchema } from "@/lib/morocco/identifiers";
import { DEFAULT_ROLES, resolveRolePermissions } from "@/platform/permissions/default-roles";
import { seedDefaultSequences } from "@/platform/sequences/sequences";
import { Prisma, type Plan, type TenantStatus } from "@/generated/prisma/client";

export const PASSWORD_MIN_LENGTH = 10;
export const TRIAL_DAYS = 10;
/** Offer given at signup, with its free trial. */
export const SIGNUP_PLAN_CODE = "MENSUELLE";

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

export type CompanyCore = { legalName: string; ice: string; city: string; ownerName: string; email: string; locale: "fr" | "ar" | "en" };

/**
 * Everything a new company space needs, inside the caller's transaction: tenant, company profile, settings, the 12
 * default roles, the owner's admin membership, the current fiscal year, its sequences and the offer's modules.
 * With a password hash the owner is ACTIVE at once (online signup); without, the membership is INVITED and the owner
 * chooses a password through an invitation link (account created by the Super Admin).
 */
export async function createCompanyTx(
  tx: Tx,
  args: CompanyCore & { tenantId: string; plan: Plan; status: TenantStatus; trialEndsAt: Date | null; passwordHash: string | null; auditUserId: string | null },
): Promise<{ userId: string; membershipId: string }> {
  // A person invited by another company (user row without any credential) may still get their own company:
  // the row is reused instead of failing with EMAIL_TAKEN. An existing account is reused only by invitation.
  const existing = await tx.user.findUnique({ where: { email: args.email }, include: { accounts: { where: { providerId: "credential" }, select: { id: true } } } });
  let userId: string;
  if (existing && (existing.accounts.length === 0 || !args.passwordHash)) {
    userId = existing.id;
    if (existing.accounts.length === 0) await tx.user.update({ where: { id: userId }, data: { name: args.ownerName, locale: args.locale } });
  } else {
    userId = randomUUID();
    await tx.user.create({ data: { id: userId, name: args.ownerName, email: args.email, locale: args.locale } });
  }
  if (args.passwordHash) {
    await tx.account.create({ data: { userId, accountId: userId, providerId: "credential", password: args.passwordHash } });
  }
  const { tenantId, plan } = args;
  await tx.tenant.create({
    data: { id: tenantId, name: args.legalName, slug: slugify(args.legalName), planId: plan.id, status: args.status, trialEndsAt: args.trialEndsAt },
  });
  await tx.companyProfile.create({ data: { tenantId, legalName: args.legalName, ice: args.ice, city: args.city, email: args.email } });
  await tx.tenantSettings.create({ data: { tenantId, defaultLocale: args.locale } });

  let adminRoleId = "";
  for (const def of DEFAULT_ROLES) {
    const role = await tx.role.create({ data: { tenantId, key: def.key, name: def.name, system: true } });
    await tx.rolePermission.createMany({ data: resolveRolePermissions(def).map((permission) => ({ tenantId, roleId: role.id, permission })) });
    if (def.key === "admin") adminRoleId = role.id;
  }
  const membership = await tx.membership.create({
    data: { tenantId, userId, roleId: adminRoleId, status: args.passwordHash ? "ACTIVE" : "INVITED" },
    select: { id: true },
  });

  const year = currentYearInCasablanca();
  const fy = await tx.fiscalYear.create({
    data: { tenantId, code: String(year), startDate: new Date(`${year}-01-01T00:00:00Z`), endDate: new Date(`${year}-12-31T00:00:00Z`) },
  });
  await seedDefaultSequences(tx, tenantId, fy.id);
  await tx.tenantModule.createMany({ data: plan.modules.map((moduleKey) => ({ tenantId, moduleKey, enabled: true })) });
  await tx.auditLog.create({
    data: { tenantId, userId: args.auditUserId ?? userId, action: args.passwordHash ? "tenant.signup" : "platform.tenant_create", entity: "tenant", entityId: tenantId },
  });
  return { userId, membershipId: membership.id };
}

export const trialEnd = (now = Date.now()) => new Date(now + TRIAL_DAYS * 86_400_000);

/** Online signup: the owner chooses a password, the company starts on the signup offer with its free trial. */
export async function createTenantWithOwner(raw: SignupInput): Promise<{ tenantId: string; userId: string }> {
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SignupError("VALIDATION", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  }
  const input = parsed.data;
  const plan = await appDb.plan.findUnique({ where: { code: SIGNUP_PLAN_CODE } });
  if (!plan || !plan.active) throw new SignupError("NO_PLAN");

  const tenantId = randomUUID();
  const passwordHash = await hashPassword(input.password);
  try {
    // The tenant id is known before the transaction, so RLS applies to every row written below.
    const { userId } = await withTenant({ tenantId, userId: null }, (tx) =>
      createCompanyTx(tx, { ...input, tenantId, plan, status: "TRIAL", trialEndsAt: trialEnd(), passwordHash, auditUserId: null }));
    return { tenantId, userId };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new SignupError("EMAIL_TAKEN", { email: ["errors.email_taken"] });
    }
    throw e;
  }
}
