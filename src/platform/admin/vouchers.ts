import { z } from "zod";
import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import { nextPlatformNumber } from "./numbering";
import { DEFAULT_MESSAGE, type ActionErrorCode, type ActionResult } from "@/platform/actions/errors";
import type { Prisma, PlanPeriod, VoucherStatus } from "@/generated/prisma/client";

/** Printed on every "bon pour" (owner's wording). */
export const VOUCHER_REASON = "ERP GESTION COMMERCIALE MAROC";
export const VOUCHER_METHODS = ["VIREMENT", "WAFACASH", "CASHPLUS", "AUTRE"] as const;
export const VOUCHERS_PAGE_SIZE = 25;

const fail = (code: ActionErrorCode, messageKey: string = DEFAULT_MESSAGE[code], fieldErrors?: Record<string, string[]>): ActionResult<never> => ({
  ok: false, error: fieldErrors ? { code, messageKey, fieldErrors } : { code, messageKey },
});
const invalid = (e: z.ZodError) => fail("VALIDATION", DEFAULT_MESSAGE.VALIDATION, z.flattenError(e).fieldErrors as Record<string, string[]>);
const yearInCasablanca = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Casablanca", year: "numeric" }).format(new Date()));

/** Paid companies of a limited offer, counted at payment validation. */
async function soldSeats(tx: Prisma.TransactionClient, planId: string) {
  return tx.paymentVoucher.count({ where: { planId, status: "PAID" } });
}

export async function lifetimeSeats(planCode: string): Promise<{ sold: number; max: number | null }> {
  const plan = await platformDb.plan.findUniqueOrThrow({ where: { code: planCode } });
  return { sold: await soldSeats(platformDb, plan.id), max: plan.maxSubscriptions };
}

/** A company already paid for life needs no further voucher. */
async function isLifetimeTenant(tx: Prisma.TransactionClient, tenantId: string) {
  return (await tx.paymentVoucher.count({ where: { tenantId, status: "PAID", period: "LIFETIME" } })) > 0;
}

const createSchema = z.object({ tenantId: z.uuid(), planCode: z.string().min(1, { message: "errors.required" }) });

/** Creates a voucher inside the caller's transaction (also used when the Super Admin creates an account). */
export async function createVoucherTx(tx: Prisma.TransactionClient, adminUserId: string, tenantId: string, planCode: string): Promise<ActionResult<{ id: string; number: string }>> {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, include: { companyProfiles: { select: { legalName: true } } } });
  const plan = await tx.plan.findUnique({ where: { code: planCode } });
  if (!tenant || !plan || !plan.active) return fail("NOT_FOUND");
  if (await isLifetimeTenant(tx, tenantId)) return fail("CONFLICT", "errors.already_lifetime");
  if (plan.maxSubscriptions !== null && (await soldSeats(tx, plan.id)) >= plan.maxSubscriptions) return fail("CONFLICT", "errors.lifetime_sold_out");
  const number = await nextPlatformNumber(tx, "BP", yearInCasablanca());
  const v = await tx.paymentVoucher.create({
    data: {
      tenantId, number, planId: plan.id, planCode: plan.code, planName: plan.name as Prisma.InputJsonValue, period: plan.period,
      reason: VOUCHER_REASON, clientName: tenant.companyProfiles[0]?.legalName ?? tenant.name, amountMad: plan.priceMad, createdById: adminUserId,
    },
    select: { id: true, number: true },
  });
  await tx.auditLog.create({ data: { tenantId, userId: adminUserId, action: "platform.voucher_create", entity: "payment_voucher", entityId: v.id, after: { number, plan: plan.code, amount: plan.priceMad.toFixed(2) } } });
  return { ok: true, data: v };
}

export async function createVoucher(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string; number: string }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error);
  return platformDb.$transaction((tx) => createVoucherTx(tx, adminUserId, parsed.data.tenantId, parsed.data.planCode));
}

/** One more month or year from the later of today and the current end; lifetime has no end. */
export function coveredUntil(period: PlanPeriod, currentEnd: Date | null, now: Date): Date | null {
  if (period === "LIFETIME") return null;
  const base = new Date(Math.max(now.getTime(), currentEnd?.getTime() ?? 0));
  const d = new Date(base);
  if (period === "MONTH") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}

const paySchema = z.object({
  voucherId: z.uuid(),
  method: z.enum(VOUCHER_METHODS, { message: "errors.required" }),
  reference: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(120).optional()),
});

/** The Super Admin confirms the money arrived: the company becomes ACTIVE on the voucher's offer. */
export async function markVoucherPaid(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string; coveredUntil: Date | null }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = paySchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error);
  const { voucherId, method, reference } = parsed.data;
  return platformDb.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM payment_voucher WHERE id = ${voucherId}::uuid FOR UPDATE`;
    const v = await tx.paymentVoucher.findUnique({ where: { id: voucherId }, include: { plan: true } });
    if (!v) return fail("NOT_FOUND");
    if (v.status !== "PENDING") return fail("CONFLICT", "errors.voucher_not_pending");
    // The plan row serialises validations of a limited offer: the last seat is sold once.
    await tx.$queryRaw`SELECT id FROM plan WHERE id = ${v.planId}::uuid FOR UPDATE`;
    if (v.plan.maxSubscriptions !== null && (await soldSeats(tx, v.planId)) >= v.plan.maxSubscriptions) return fail("CONFLICT", "errors.lifetime_sold_out");
    await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${v.tenantId}::uuid FOR UPDATE`;
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: v.tenantId } });
    const until = coveredUntil(v.period, tenant.paidUntil, new Date());
    await tx.paymentVoucher.update({ where: { id: v.id }, data: { status: "PAID", method, reference: reference ?? null, paidAt: new Date(), coveredUntil: until, decidedById: adminUserId } });
    await tx.tenant.update({ where: { id: v.tenantId }, data: { status: "ACTIVE", planId: v.planId, paidUntil: until } });
    // Every offer includes the same modules: the ones the company did not have yet are switched on.
    await tx.tenantModule.createMany({ data: v.plan.modules.map((moduleKey) => ({ tenantId: v.tenantId, moduleKey, enabled: true })), skipDuplicates: true });
    await tx.auditLog.create({
      data: { tenantId: v.tenantId, userId: adminUserId, action: "platform.voucher_paid", entity: "payment_voucher", entityId: v.id,
        before: { status: tenant.status, paidUntil: tenant.paidUntil }, after: { number: v.number, method, reference: reference ?? null, paidUntil: until } },
    });
    return { ok: true as const, data: { id: v.id, coveredUntil: until } };
  });
}

export async function cancelVoucher(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = z.object({ voucherId: z.uuid() }).safeParse(raw);
  if (!parsed.success) return invalid(parsed.error);
  return platformDb.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM payment_voucher WHERE id = ${parsed.data.voucherId}::uuid FOR UPDATE`;
    const v = await tx.paymentVoucher.findUnique({ where: { id: parsed.data.voucherId } });
    if (!v) return fail("NOT_FOUND");
    if (v.status !== "PENDING") return fail("CONFLICT", "errors.voucher_not_pending");
    await tx.paymentVoucher.update({ where: { id: v.id }, data: { status: "CANCELLED", decidedById: adminUserId } });
    await tx.auditLog.create({ data: { tenantId: v.tenantId, userId: adminUserId, action: "platform.voucher_cancel", entity: "payment_voucher", entityId: v.id, before: { number: v.number } } });
    return { ok: true as const, data: { id: v.id } };
  });
}

export async function listVouchers(args: { status?: VoucherStatus; page: number }) {
  const where: Prisma.PaymentVoucherWhereInput = args.status ? { status: args.status } : {};
  const page = Math.max(1, args.page);
  const [total, rows] = await Promise.all([
    platformDb.paymentVoucher.count({ where }),
    platformDb.paymentVoucher.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * VOUCHERS_PAGE_SIZE, take: VOUCHERS_PAGE_SIZE }),
  ]);
  return { total, page, pageSize: VOUCHERS_PAGE_SIZE, rows };
}

export async function getVoucher(id: string) {
  return platformDb.paymentVoucher.findUnique({ where: { id } });
}
