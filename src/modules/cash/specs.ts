import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { isUniqueViolation } from "@/platform/db/errors";
import { madAmountSchema } from "@/lib/money";
import { codeSchema, idSchema, optionalText } from "@/modules/settings/shared";
import type { CashMovementKind } from "@/generated/prisma/client";
import { casablancaToday } from "@/platform/fiscal/rates";
import { postCashMovement } from "@/modules/accounting/posting";

/** Movements that bring cash in; every other kind takes cash out. */
// Cancelled supplier payments and expenses bring their cash back into the session.
export const INFLOWS: readonly CashMovementKind[] = ["PAYMENT_IN", "CASH_IN", "POS_SALE", "SUPPLIER_PAYMENT_CANCEL", "EXPENSE_CANCEL"];
const money = (d: Decimal.Value) => new Decimal(d).toFixed(2);
const memberId = (ctx: { membershipId: string }) => ctx.membershipId || null;

/** Opening amount + inflows − outflows of a session, read inside the caller's transaction. */
export async function expectedCash(tx: Tx, sessionId: string): Promise<Decimal> {
  const s = await tx.cashSession.findUniqueOrThrow({ where: { id: sessionId }, select: { openingAmount: true } });
  const moves = await tx.cashMovement.findMany({ where: { sessionId }, select: { kind: true, amount: true } });
  return moves.reduce((acc, m) => (INFLOWS.includes(m.kind) ? acc.plus(m.amount.toString()) : acc.minus(m.amount.toString())), new Decimal(s.openingAmount.toString()));
}

/** Locks an open session of the company (cash payments and movements go through here). */
export async function lockOpenSession(tx: Tx, sessionId: string) {
  await tx.$queryRaw`SELECT id FROM cash_session WHERE id = ${sessionId}::uuid FOR UPDATE`;
  const s = await tx.cashSession.findUnique({ where: { id: sessionId } });
  if (!s) throw new ActionError("NOT_FOUND", "errors.notFound");
  if (s.status !== "OPEN") throw new ActionError("CONFLICT", "errors.cash_session_closed");
  return s;
}

// ── Caisses ──
const registerInput = z.object({ code: codeSchema, name: z.string().trim().min(2, { message: "errors.required" }).max(80), branchId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()) });

export const createRegisterSpec: ActionSpec<z.infer<typeof registerInput>, { id: string }> = {
  permission: "cash.registers.create", module: "cash", input: registerInput,
  audit: { action: "cash.register_create", entity: "cash_register" },
  handler: async ({ ctx, input, tx }) => {
    try {
      return await tx.cashRegister.create({ data: { tenantId: ctx.tenantId, code: input.code, name: input.name, branchId: input.branchId ?? null }, select: { id: true } });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
      throw e;
    }
  },
};

const checkbox = z.preprocess((v) => (v === undefined ? undefined : v === true || v === "true" || v === "on"), z.boolean().optional());
const updateRegisterInput = z.object({ id: z.uuid(), name: z.string().trim().min(2, { message: "errors.required" }).max(80), active: z.coerce.boolean(), offlineAllowed: checkbox });
export const updateRegisterSpec: ActionSpec<z.infer<typeof updateRegisterInput>, { id: string }> = {
  permission: "cash.registers.update", module: "cash", input: updateRegisterInput,
  audit: { action: "cash.register_update", entity: "cash_register" },
  handler: async ({ input, tx }) => {
    const r = await tx.cashRegister.findUnique({ where: { id: input.id } });
    if (!r) throw new ActionError("NOT_FOUND", "errors.notFound");
    // An open session bound to a device may hold tickets not sent yet: the register stays offline-capable until it closes.
    if (input.offlineAllowed === false && r.offlineAllowed && (await tx.cashSession.count({ where: { registerId: r.id, status: "OPEN", posDeviceId: { not: null } } }))) {
      throw new ActionError("CONFLICT", "errors.pos_register_bound");
    }
    return tx.cashRegister.update({ where: { id: input.id }, data: { name: input.name, active: input.active, ...(input.offlineAllowed === undefined ? {} : { offlineAllowed: input.offlineAllowed }) }, select: { id: true } });
  },
};

export type RegisterRow = { id: string; code: string; name: string; active: boolean; offlineAllowed: boolean; openSession: { id: string; openedAt: Date; expectedAmount: string; deviceBound: boolean } | null };
export const listRegistersSpec: ActionSpec<Record<string, never>, RegisterRow[]> = {
  permission: "cash.registers.view", module: "cash", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const regs = await tx.cashRegister.findMany({ orderBy: { code: "asc" }, include: { sessions: { where: { status: "OPEN" }, take: 1 } } });
    const rows: RegisterRow[] = [];
    for (const r of regs) {
      const s = r.sessions[0];
      rows.push({ id: r.id, code: r.code, name: r.name, active: r.active, offlineAllowed: r.offlineAllowed, openSession: s ? { id: s.id, openedAt: s.openedAt, expectedAmount: money(await expectedCash(tx, s.id)), deviceBound: Boolean(s.posDeviceId) } : null });
    }
    return rows;
  },
};

/** Open sessions the member can put a cash payment on. */
export const openSessionsSpec: ActionSpec<Record<string, never>, { id: string; label: string }[]> = {
  permission: "sales.payments.create", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const ss = await tx.cashSession.findMany({ where: { status: "OPEN" }, include: { register: { select: { code: true, name: true } } }, orderBy: { openedAt: "asc" } });
    return ss.map((s) => ({ id: s.id, label: `${s.register.code} — ${s.register.name}` }));
  },
};

// ── Sessions ──
const openInput = z.object({ registerId: z.uuid(), openingAmount: madAmountSchema() });
export const openSessionSpec: ActionSpec<z.infer<typeof openInput>, { id: string }> = {
  permission: "cash.sessions.create", module: "cash", input: openInput,
  audit: { action: "cash.session_open", entity: "cash_session" },
  handler: async ({ ctx, input, tx }) => {
    await tx.$queryRaw`SELECT id FROM cash_register WHERE id = ${input.registerId}::uuid FOR UPDATE`;
    const r = await tx.cashRegister.findUnique({ where: { id: input.registerId } });
    if (!r) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (!r.active) throw new ActionError("CONFLICT", "errors.cash_register_archived");
    if (await tx.cashSession.count({ where: { registerId: r.id, status: "OPEN" } })) throw new ActionError("CONFLICT", "errors.cash_session_already_open");
    return tx.cashSession.create({ data: { tenantId: ctx.tenantId, registerId: r.id, openingAmount: input.openingAmount, openedById: memberId(ctx) }, select: { id: true } });
  },
};

const movementInput = z.object({
  sessionId: z.uuid(),
  kind: z.enum(["CASH_IN", "BANK_DEPOSIT", "EXPENSE"], { message: "errors.required" }),
  amount: madAmountSchema().refine((v) => Number(v) > 0, { message: "errors.amount_positive" }),
  label: z.string().trim().min(2, { message: "errors.required" }).max(200),
  reference: optionalText(100),
});
export const addMovementSpec: ActionSpec<z.infer<typeof movementInput>, { id: string }> = {
  permission: "cash.sessions.update", module: "cash", input: movementInput,
  audit: { action: "cash.movement", entity: "cash_movement" },
  handler: async ({ ctx, input, tx }) => {
    await lockOpenSession(tx, input.sessionId);
    if (!INFLOWS.includes(input.kind) && (await expectedCash(tx, input.sessionId)).lessThan(input.amount)) {
      throw new ActionError("CONFLICT", "errors.cash_insufficient", { amount: ["errors.cash_insufficient"] });
    }
    const m = await tx.cashMovement.create({
      data: { tenantId: ctx.tenantId, sessionId: input.sessionId, kind: input.kind, amount: input.amount, label: input.label, reference: input.reference ?? null, createdById: memberId(ctx) },
      select: { id: true },
    });
    await postCashMovement(tx, ctx.tenantId, m.id, casablancaToday());
    return m;
  },
};

const closeInput = z.object({ sessionId: z.uuid(), countedAmount: madAmountSchema(), notes: optionalText(500), deviceId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()) });
export const closeSessionSpec: ActionSpec<z.infer<typeof closeInput>, { id: string; expectedAmount: string; difference: string }> = {
  permission: "cash.sessions.update", module: "cash", input: closeInput,
  handler: async ({ ctx, input, tx }) => {
    const session = await lockOpenSession(tx, input.sessionId);
    // A session bound to a sales device closes from that device, once its queue of offline tickets is sent.
    if (session.posDeviceId && session.posDeviceId !== input.deviceId) throw new ActionError("CONFLICT", "errors.pos_close_from_device");
    const expected = await expectedCash(tx, input.sessionId);
    const difference = new Decimal(input.countedAmount).minus(expected);
    await tx.cashSession.update({
      where: { id: input.sessionId },
      data: { status: "CLOSED", closedAt: new Date(), closedById: memberId(ctx), expectedAmount: expected.toFixed(2), countedAmount: input.countedAmount, difference: difference.toFixed(2), closingNotes: input.notes ?? null },
    });
    const out = { id: input.sessionId, expectedAmount: expected.toFixed(2), difference: difference.toFixed(2) };
    await recordAudit(tx, ctx, { action: "cash.session_close", entity: "cash_session", entityId: input.sessionId, after: { ...out, countedAmount: input.countedAmount } });
    return out;
  },
};

export type SessionDetail = {
  id: string; status: "OPEN" | "CLOSED"; register: { id: string; code: string; name: string };
  openedAt: Date; openedBy: string | null; openingAmount: string; closedAt: Date | null; closedBy: string | null;
  expectedAmount: string; countedAmount: string | null; difference: string | null; closingNotes: string | null;
  movements: { id: string; kind: CashMovementKind; amount: string; label: string; reference: string | null; paymentId: string | null; supplierPaymentId: string | null; expenseId: string | null; createdAt: Date }[];
};
export const getSessionSpec: ActionSpec<z.infer<typeof idSchema>, SessionDetail> = {
  permission: "cash.sessions.view", module: "cash", input: idSchema,
  handler: async ({ input, tx }) => {
    const s = await tx.cashSession.findUnique({
      where: { id: input.id },
      include: { register: true, openedBy: { include: { user: { select: { name: true } } } }, closedBy: { include: { user: { select: { name: true } } } }, movements: { orderBy: { createdAt: "asc" } } },
    });
    if (!s) throw new ActionError("NOT_FOUND", "errors.notFound");
    return {
      id: s.id, status: s.status, register: { id: s.register.id, code: s.register.code, name: s.register.name },
      openedAt: s.openedAt, openedBy: s.openedBy?.user.name ?? null, openingAmount: money(s.openingAmount.toString()),
      closedAt: s.closedAt, closedBy: s.closedBy?.user.name ?? null,
      expectedAmount: s.expectedAmount ? money(s.expectedAmount.toString()) : money(await expectedCash(tx, s.id)),
      countedAmount: s.countedAmount ? money(s.countedAmount.toString()) : null, difference: s.difference ? money(s.difference.toString()) : null, closingNotes: s.closingNotes,
      movements: s.movements.map((m) => ({ id: m.id, kind: m.kind, amount: money(m.amount.toString()), label: m.label, reference: m.reference, paymentId: m.paymentId, supplierPaymentId: m.supplierPaymentId, expenseId: m.expenseId, createdAt: m.createdAt })),
    };
  },
};

export const SESSIONS_PAGE_SIZE = 25;
const listSessionsInput = z.object({ registerId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()), page: z.coerce.number().int().min(1).default(1) });
export const listSessionsSpec: ActionSpec<z.infer<typeof listSessionsInput>, { total: number; rows: { id: string; registerCode: string; status: "OPEN" | "CLOSED"; openedAt: Date; closedAt: Date | null; openingAmount: string; difference: string | null }[] }> = {
  permission: "cash.sessions.view", module: "cash", input: listSessionsInput,
  handler: async ({ input, tx }) => {
    const where = input.registerId ? { registerId: input.registerId } : {};
    const total = await tx.cashSession.count({ where });
    const rows = await tx.cashSession.findMany({ where, orderBy: { openedAt: "desc" }, skip: (input.page - 1) * SESSIONS_PAGE_SIZE, take: SESSIONS_PAGE_SIZE, include: { register: { select: { code: true } } } });
    return { total, rows: rows.map((s) => ({ id: s.id, registerCode: s.register.code, status: s.status, openedAt: s.openedAt, closedAt: s.closedAt, openingAmount: money(s.openingAmount.toString()), difference: s.difference ? money(s.difference.toString()) : null })) };
  },
};
