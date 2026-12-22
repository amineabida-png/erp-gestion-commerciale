import { z } from "zod";
import { fieldMessage } from "@/platform/actions/field-message";
import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import { DEFAULT_MESSAGE, type ActionErrorCode, type ActionResult } from "@/platform/actions/errors";
import { currentUsage, type LimitKey, type PlanLimits } from "@/platform/tenancy/limits";
import { effectiveTenantStatus } from "@/platform/tenancy/status";
import { createCompanyTx, signupSchema, trialEnd } from "@/platform/tenancy/signup";
import { issueInvitation } from "@/modules/users/members/invitations";
import { createVoucherTx } from "./vouchers";
import { randomUUID } from "node:crypto";
import type { Prisma, TenantStatus } from "@/generated/prisma/client";

const LIMIT_KEYS: LimitKey[] = ["maxUsers", "maxBranches", "maxWarehouses"];
export const TENANTS_PAGE_SIZE = 25;

const fail = (code: ActionErrorCode, fieldErrors?: Record<string, string[]>, messageKey: string = DEFAULT_MESSAGE[code]): ActionResult<never> => ({
  ok: false, error: fieldErrors ? { code, messageKey, fieldErrors } : { code, messageKey },
});
const validation = (e: z.ZodError) => fail("VALIDATION", z.flattenError(e).fieldErrors as Record<string, string[]>);

/** What the Super Admin must look at: a finished trial, or a paid period that ended (lifetime never ends). */
export type TenantAlert = "trial_over" | "renewal_due" | null;
function alertOf(t: { status: TenantStatus; trialEndsAt: Date | null; paidUntil: Date | null; plan: { period: string } }, now: Date): TenantAlert {
  if (t.status === "TRIAL" && t.trialEndsAt && t.trialEndsAt <= now) return "trial_over";
  if (t.status === "ACTIVE" && t.plan.period !== "LIFETIME" && t.paidUntil && t.paidUntil <= now) return "renewal_due";
  return null;
}

/** Search by company name, ICE or an administrator's email; filtered on the stored status. */
export async function listTenants(args: { q?: string; status?: TenantStatus; page: number; pageSize?: number }) {
  const q = args.q?.trim();
  const where: Prisma.TenantWhereInput = {
    ...(args.status ? { status: args.status } : {}),
    ...(q ? {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { companyProfiles: { some: { OR: [{ legalName: { contains: q, mode: "insensitive" } }, { ice: { contains: q } }] } } },
        { memberships: { some: { role: { key: "admin" }, user: { email: { contains: q, mode: "insensitive" } } } } },
      ],
    } : {}),
  };
  const page = Math.max(1, args.page);
  const pageSize = args.pageSize ?? TENANTS_PAGE_SIZE;
  const total = await platformDb.tenant.count({ where });
  const tenants = await platformDb.tenant.findMany({
    where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
    include: { plan: { select: { code: true, period: true } }, companyProfiles: { select: { ice: true, city: true } }, _count: { select: { memberships: { where: { status: "ACTIVE" } } } } },
  });
  const now = new Date();
  return {
    total, page, pageSize,
    rows: tenants.map((t) => ({
      id: t.id, name: t.name, ice: t.companyProfiles[0]?.ice ?? null, city: t.companyProfiles[0]?.city ?? null,
      planCode: t.plan.code, status: t.status, createdAt: t.createdAt, members: t._count.memberships, paidUntil: t.paidUntil,
      effective: effectiveTenantStatus({ status: t.status, trialEndsAt: t.trialEndsAt }, now),
      alert: alertOf(t, now),
    })),
  };
}

async function usageOf(tenantId: string, limits: PlanLimits) {
  return platformDb.$transaction(async (tx) => {
    const usage = {} as Record<LimitKey, { used: number; max: number | null }>;
    for (const k of LIMIT_KEYS) usage[k] = { used: await currentUsage(tx, tenantId, k), max: limits[k] ?? null };
    return usage;
  });
}

export async function getTenantDetail(tenantId: string) {
  const t = await platformDb.tenant.findUnique({
    where: { id: tenantId },
    include: { plan: true, companyProfiles: true, paymentVouchers: { orderBy: { createdAt: "desc" }, take: 24 } },
  });
  if (!t) return null;
  const members = await platformDb.membership.findMany({ where: { tenantId, status: "ACTIVE" }, select: { userId: true } });
  const lastSession = await platformDb.session.findFirst({ where: { userId: { in: members.map((m) => m.userId) } }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } });
  const now = new Date();
  return {
    tenant: t,
    profile: t.companyProfiles[0] ?? null,
    plan: { ...t.plan, limits: t.plan.limits as PlanLimits },
    usage: await usageOf(tenantId, t.plan.limits as PlanLimits),
    activeMembers: members.length,
    lastActivityAt: lastSession?.updatedAt ?? null,
    effective: effectiveTenantStatus({ status: t.status, trialEndsAt: t.trialEndsAt }, now),
    alert: alertOf(t, now),
    vouchers: t.paymentVouchers,
  };
}

const changePlanSchema = z.object({ tenantId: z.uuid(), planCode: z.string().min(1) });

/** Refused when the company already exceeds a limit of the new plan; modules outside the plan are switched off. */
export async function changeTenantPlan(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = changePlanSchema.safeParse(raw);
  if (!parsed.success) return validation(parsed.error);
  const { tenantId, planCode } = parsed.data;
  return platformDb.$transaction(async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, include: { plan: { select: { code: true } } } });
    const plan = await tx.plan.findUnique({ where: { code: planCode } });
    if (!tenant || !plan) return fail("NOT_FOUND");
    // Lock the tenant row: no member/branch can be added between the check and the switch.
    await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${tenantId}::uuid FOR UPDATE`;
    const limits = plan.limits as PlanLimits;
    const over: string[] = [];
    for (const k of LIMIT_KEYS) {
      const max = limits[k];
      if (max === null || max === undefined) continue;
      const used = await currentUsage(tx, tenantId, k);
      if (used > max) over.push(fieldMessage(`tenants.overrun_${k}`, { used, max }));
    }
    if (over.length) return fail("LIMIT_REACHED", { planCode: over }, "errors.plan_limits_exceeded");
    await tx.tenant.update({ where: { id: tenantId }, data: { planId: plan.id } });
    const off = await tx.tenantModule.findMany({ where: { tenantId, enabled: true, moduleKey: { notIn: plan.modules } }, select: { moduleKey: true } });
    if (off.length) await tx.tenantModule.updateMany({ where: { tenantId, moduleKey: { in: off.map((m) => m.moduleKey) } }, data: { enabled: false } });
    await tx.auditLog.create({
      data: { tenantId, userId: adminUserId, action: "platform.plan_change", entity: "tenant", entityId: tenantId,
        before: { plan: tenant.plan.code }, after: { plan: plan.code, modulesDisabled: off.map((m) => m.moduleKey) } },
    });
    return { ok: true as const, data: { id: tenantId } };
  });
}

const extendSchema = z.object({ tenantId: z.uuid(), days: z.coerce.number().int().min(1, { message: "errors.trial_days_range" }).max(90, { message: "errors.trial_days_range" }) });

export async function extendTrial(adminUserId: string, raw: unknown): Promise<ActionResult<{ trialEndsAt: Date }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = extendSchema.safeParse(raw);
  if (!parsed.success) return validation(parsed.error);
  const { tenantId, days } = parsed.data;
  return platformDb.$transaction(async (tx) => {
    const t = await tx.tenant.findUnique({ where: { id: tenantId } });
    if (!t) return fail("NOT_FOUND");
    if (t.status !== "TRIAL") return fail("CONFLICT");
    await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${tenantId}::uuid FOR UPDATE`;
    // From the current end, or from now if the trial already ended.
    const base = Math.max(t.trialEndsAt?.getTime() ?? 0, Date.now());
    const trialEndsAt = new Date(base + days * 86_400_000);
    await tx.tenant.update({ where: { id: tenantId }, data: { trialEndsAt } });
    await tx.auditLog.create({
      data: { tenantId, userId: adminUserId, action: "platform.trial_extend", entity: "tenant", entityId: tenantId, before: { trialEndsAt: t.trialEndsAt }, after: { trialEndsAt, days } },
    });
    return { ok: true as const, data: { trialEndsAt } };
  });
}

const activeSchema = z.object({
  tenantId: z.uuid(),
  active: z.coerce.boolean(),
  reason: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(500).optional()),
}).refine((v) => v.active || (v.reason?.length ?? 0) >= 5, { path: ["reason"], message: "errors.reason_required" });

/**
 * Manual activation (payment received, or a commercial gesture) and deactivation (a reason is required). Deactivating
 * never deletes anything: the company keeps read access and exports.
 */
export async function setTenantActive(adminUserId: string, raw: unknown): Promise<ActionResult<{ status: TenantStatus }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = activeSchema.safeParse(raw);
  if (!parsed.success) return validation(parsed.error);
  const { tenantId, active, reason } = parsed.data;
  return platformDb.$transaction(async (tx) => {
    const t = await tx.tenant.findUnique({ where: { id: tenantId } });
    if (!t) return fail("NOT_FOUND");
    const status: TenantStatus = active ? "ACTIVE" : "SUSPENDED";
    await tx.tenant.update({ where: { id: tenantId }, data: { status } });
    await tx.auditLog.create({
      data: { tenantId, userId: adminUserId, action: active ? "platform.activate" : "platform.deactivate", entity: "tenant", entityId: tenantId, before: { status: t.status }, after: { status, reason: reason ?? null } },
    });
    return { ok: true as const, data: { status } };
  });
}

const createAccountSchema = signupSchema.omit({ password: true, locale: true }).extend({
  planCode: z.string().min(1, { message: "errors.required" }),
  start: z.enum(["TRIAL", "ACTIVE"], { message: "errors.required" }),
  withVoucher: z.coerce.boolean(),
});

/**
 * Account created by the Super Admin: the company on the chosen offer, either in its 10-day trial or active at once,
 * optionally with its "bon pour". The owner gets no password: the returned invitation link lets them choose one
 * (sent by email too when email is configured).
 */
export async function createTenantByAdmin(adminUserId: string, raw: unknown): Promise<ActionResult<{ tenantId: string; inviteUrl: string; emailed: boolean; voucherId: string | null }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = createAccountSchema.safeParse(raw);
  if (!parsed.success) return validation(parsed.error);
  const input = parsed.data;
  return platformDb.$transaction(async (tx) => {
    const plan = await tx.plan.findUnique({ where: { code: input.planCode } });
    if (!plan || !plan.active) return fail("VALIDATION", { planCode: ["errors.required"] });
    const tenantId = randomUUID();
    const { membershipId } = await createCompanyTx(tx, {
      ...input, locale: "fr", tenantId, plan, status: input.start, trialEndsAt: input.start === "TRIAL" ? trialEnd() : null, passwordHash: null, auditUserId: adminUserId,
    });
    let voucherId: string | null = null;
    if (input.withVoucher) {
      const v = await createVoucherTx(tx, adminUserId, tenantId, plan.code);
      if (!v.ok) throw new Error(`bon pour : ${v.error.messageKey}`);
      voucherId = v.data.id;
    }
    const invitation = await issueInvitation(tx, { tenantId, membershipId, email: input.email, companyName: input.legalName });
    return { ok: true as const, data: { tenantId, inviteUrl: invitation.url, emailed: invitation.emailed, voucherId } };
  }, { timeout: 30_000 });
}
