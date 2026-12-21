import { z } from "zod";
import { fieldMessage } from "@/platform/actions/field-message";
import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import { DEFAULT_MESSAGE, type ActionErrorCode, type ActionResult } from "@/platform/actions/errors";
import { currentUsage, type LimitKey, type PlanLimits } from "@/platform/tenancy/limits";
import { DEFAULT_GRACE_DAYS, effectiveTenantStatus } from "@/platform/tenancy/status";
import type { Prisma, TenantStatus } from "@/generated/prisma/client";

const LIMIT_KEYS: LimitKey[] = ["maxUsers", "maxBranches", "maxWarehouses"];
export const TENANTS_PAGE_SIZE = 25;

const fail = (code: ActionErrorCode, fieldErrors?: Record<string, string[]>, messageKey: string = DEFAULT_MESSAGE[code]): ActionResult<never> => ({
  ok: false, error: fieldErrors ? { code, messageKey, fieldErrors } : { code, messageKey },
});
const validation = (e: z.ZodError) => fail("VALIDATION", z.flattenError(e).fieldErrors as Record<string, string[]>);

async function graceDays() {
  return (await platformDb.platformSetting.findUnique({ where: { id: 1 }, select: { graceDays: true } }))?.graceDays ?? DEFAULT_GRACE_DAYS;
}

async function oldestUnpaidDueAt(tenantIds: string[]) {
  const rows = await platformDb.subscriptionInvoice.groupBy({
    by: ["tenantId"], where: { tenantId: { in: tenantIds }, kind: "INVOICE", status: "ISSUED" }, _min: { dueAt: true },
  });
  return new Map(rows.map((r) => [r.tenantId, r._min.dueAt]));
}

/** Search by company name, ICE or an administrator's email; filtered on the stored status. */
export async function listTenants(args: { q?: string; status?: TenantStatus; page: number }) {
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
  const total = await platformDb.tenant.count({ where });
  const tenants = await platformDb.tenant.findMany({
    where, orderBy: { createdAt: "desc" }, skip: (page - 1) * TENANTS_PAGE_SIZE, take: TENANTS_PAGE_SIZE,
    include: { plan: { select: { code: true } }, companyProfiles: { select: { ice: true, city: true } }, _count: { select: { memberships: { where: { status: "ACTIVE" } } } } },
  });
  const unpaid = await oldestUnpaidDueAt(tenants.map((t) => t.id));
  const grace = await graceDays();
  const now = new Date();
  return {
    total, page, pageSize: TENANTS_PAGE_SIZE,
    rows: tenants.map((t) => ({
      id: t.id, name: t.name, ice: t.companyProfiles[0]?.ice ?? null, city: t.companyProfiles[0]?.city ?? null,
      planCode: t.plan.code, status: t.status, createdAt: t.createdAt, members: t._count.memberships,
      effective: effectiveTenantStatus({ status: t.status, trialEndsAt: t.trialEndsAt, oldestUnpaidDueAt: unpaid.get(t.id) ?? null }, now, grace),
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
    include: { plan: true, companyProfiles: true, subscriptionInvoices: { orderBy: { issuedAt: "desc" }, take: 24 }, subscriptionPayments: { orderBy: { createdAt: "desc" }, take: 24 } },
  });
  if (!t) return null;
  const members = await platformDb.membership.findMany({ where: { tenantId, status: "ACTIVE" }, select: { userId: true } });
  const lastSession = await platformDb.session.findFirst({ where: { userId: { in: members.map((m) => m.userId) } }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } });
  const unpaid = await oldestUnpaidDueAt([tenantId]);
  return {
    tenant: t,
    profile: t.companyProfiles[0] ?? null,
    plan: { ...t.plan, limits: t.plan.limits as PlanLimits },
    usage: await usageOf(tenantId, t.plan.limits as PlanLimits),
    activeMembers: members.length,
    lastActivityAt: lastSession?.updatedAt ?? null,
    effective: effectiveTenantStatus({ status: t.status, trialEndsAt: t.trialEndsAt, oldestUnpaidDueAt: unpaid.get(tenantId) ?? null }, new Date(), await graceDays()),
    invoices: t.subscriptionInvoices,
    payments: t.subscriptionPayments,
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
    // An unpaid invoice would still make the company read-only after its due date, in the middle of the new trial:
    // the platform cancels it with a credit note first (the period can then be billed again from the new trial end).
    await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${tenantId}::uuid FOR UPDATE`;
    const open = await tx.subscriptionInvoice.count({ where: { tenantId, kind: "INVOICE", status: "ISSUED" } });
    if (open > 0) return fail("CONFLICT", undefined, "errors.open_invoice_blocks_trial");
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

const suspendSchema = z.object({
  tenantId: z.uuid(),
  suspended: z.coerce.boolean(),
  reason: z.string().trim().min(5, { message: "errors.reason_required" }).max(500),
});

/** Suspension never deletes anything: the company keeps read access and exports. */
export async function setTenantSuspended(adminUserId: string, raw: unknown): Promise<ActionResult<{ status: TenantStatus }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = suspendSchema.safeParse(raw);
  if (!parsed.success) return validation(parsed.error);
  const { tenantId, suspended, reason } = parsed.data;
  return platformDb.$transaction(async (tx) => {
    const t = await tx.tenant.findUnique({ where: { id: tenantId } });
    if (!t) return fail("NOT_FOUND");
    const status: TenantStatus = suspended ? "SUSPENDED"
      : t.paidUntil && t.paidUntil.getTime() > Date.now() ? "ACTIVE"
      : t.trialEndsAt && !t.paidUntil ? "TRIAL"
      : "ACTIVE";
    await tx.tenant.update({ where: { id: tenantId }, data: { status } });
    await tx.auditLog.create({
      data: { tenantId, userId: adminUserId, action: suspended ? "platform.suspend" : "platform.reactivate", entity: "tenant", entityId: tenantId, before: { status: t.status }, after: { status, reason } },
    });
    return { ok: true as const, data: { status } };
  });
}
