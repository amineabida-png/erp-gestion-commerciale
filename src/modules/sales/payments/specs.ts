import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday, getCashStampRule } from "@/platform/fiscal/rates";
import { nextNumber, SequenceNotFoundError } from "@/platform/sequences/sequences";
import { isModuleEnabled } from "@/platform/tenancy/modules";
import { madAmountSchema } from "@/lib/money";
import { idSchema, optionalText } from "@/modules/settings/shared";
import { expectedCash, lockOpenSession } from "@/modules/cash/specs";
import { CASH_LIMIT_MAD, cashStamp } from "./stamp";
import { postPayment, postPaymentCancel } from "@/modules/accounting/posting";
import type { PaymentMethod } from "@/generated/prisma/client";

/** Methods for new collections (no card for now, owner's decision of 24/12/2026); older card receipts stay readable. */
export const PAYMENT_METHODS = ["ESPECES", "CHEQUE", "EFFET", "VIREMENT"] as const;
/** A cheque, a bill of exchange or a transfer is identified by its reference (number of the cheque, of the bill, of the transfer). */
const NEEDS_REFERENCE: readonly PaymentMethod[] = ["CHEQUE", "EFFET", "VIREMENT"];
const money = (d: Decimal.Value) => new Decimal(d).toFixed(2);
const isoDate = z.iso.date({ message: "errors.date_format" }).transform((v) => new Date(`${v}T00:00:00Z`));
const optionalDate = z.preprocess((v) => (v === "" || v === null ? undefined : v), isoDate.optional());

export type InvoiceBalance = { id: string; number: string | null; date: Date; totalTtc: string; credited: string; paid: string; remaining: string; status: "UNPAID" | "PARTIAL" | "PAID" };

/** Balance of validated invoices: TTC − validated credit notes issued from them − allocations of payments not cancelled. */
export async function invoiceBalances(tx: Tx, invoiceIds: string[]): Promise<Map<string, InvoiceBalance>> {
  const out = new Map<string, InvoiceBalance>();
  if (invoiceIds.length === 0) return out;
  const invoices = await tx.salesDocument.findMany({ where: { id: { in: invoiceIds }, type: "INVOICE", status: "VALIDATED" }, select: { id: true, number: true, date: true, totalTtc: true, posTicketId: true } });
  const credits = await tx.salesDocument.groupBy({ by: ["sourceDocumentId"], where: { type: "CREDIT_NOTE", status: "VALIDATED", sourceDocumentId: { in: invoiceIds } }, _sum: { totalTtc: true } });
  const allocs = await tx.paymentAllocation.groupBy({ by: ["invoiceId"], where: { invoiceId: { in: invoiceIds }, payment: { status: "VALIDATED" } }, _sum: { amount: true } });
  const credited = new Map(credits.map((c) => [c.sourceDocumentId!, new Decimal(c._sum.totalTtc?.toString() ?? 0)]));
  const paid = new Map(allocs.map((a) => [a.invoiceId, new Decimal(a._sum.amount?.toString() ?? 0)]));
  for (const i of invoices) {
    const total = new Decimal(i.totalTtc.toString());
    const c = credited.get(i.id) ?? new Decimal(0);
    // An invoice drawn from a till ticket was paid at the counter by that ticket.
    const p = i.posTicketId ? total : paid.get(i.id) ?? new Decimal(0);
    const remaining = total.minus(c).minus(p);
    const status = remaining.lte(0) ? "PAID" : p.gt(0) || c.gt(0) ? "PARTIAL" : "UNPAID";
    out.set(i.id, { id: i.id, number: i.number, date: i.date, totalTtc: money(total), credited: money(c), paid: money(p), remaining: money(remaining), status });
  }
  return out;
}

async function fiscalYearFor(tx: Tx, date: Date) {
  const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: date }, endDate: { gte: date } }, select: { id: true, status: true } });
  if (!fy) throw new ActionError("CONFLICT", "errors.fiscal_year_missing");
  if (fy.status !== "OPEN") throw new ActionError("CONFLICT", "errors.fiscal_year_closed");
  return fy.id;
}

const createInput = z.object({
  customerId: z.uuid(),
  date: isoDate,
  method: z.enum(PAYMENT_METHODS, { message: "errors.required" }),
  amount: madAmountSchema().refine((v) => Number(v) > 0, { message: "errors.amount_positive" }),
  reference: optionalText(100),
  bankName: optionalText(100),
  dueDate: optionalDate,
  cashSessionId: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional()),
  acknowledgeCashLimit: z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean()),
  notes: optionalText(500),
  allocations: z.array(z.object({ invoiceId: z.uuid(), amount: madAmountSchema().refine((v) => Number(v) > 0, { message: "errors.amount_positive" }) })).min(1, { message: "errors.allocation_required" }).max(50),
}).superRefine((v, c) => {
  if (NEEDS_REFERENCE.includes(v.method) && !v.reference) c.addIssue({ code: "custom", path: ["reference"], message: "errors.reference_required" });
  if (new Set(v.allocations.map((a) => a.invoiceId)).size !== v.allocations.length) c.addIssue({ code: "custom", path: ["allocations"], message: "errors.allocation_duplicate" });
});
type CreateInput = z.output<typeof createInput>;

/**
 * Records a payment in one transaction: invoices locked (no double payment of the same balance), allocations within
 * each balance, cash stamp and cash movement for a cash payment, number from the PAYMENT_RECEIPT sequence.
 */
export const createPaymentSpec: ActionSpec<CreateInput, { id: string; number: string; stampAmount: string }> = {
  permission: "sales.payments.create", module: "sales", input: createInput as unknown as z.ZodType<CreateInput>,
  handler: async ({ ctx, input, tx }) => {
    if (input.date.getTime() > casablancaToday().getTime()) throw new ActionError("VALIDATION", "errors.date_future", { date: ["errors.date_future"] });
    const sum = input.allocations.reduce((a, l) => a.plus(l.amount), new Decimal(0));
    if (!sum.equals(input.amount)) throw new ActionError("VALIDATION", "errors.allocation_sum_mismatch", { amount: ["errors.allocation_sum_mismatch"] });
    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new ActionError("NOT_FOUND", "errors.notFound");

    // Lock the invoices in a stable order, then check they are this customer's validated invoices.
    const ids = input.allocations.map((a) => a.invoiceId).sort();
    for (const id of ids) await tx.$queryRaw`SELECT id FROM sales_document WHERE id = ${id}::uuid FOR UPDATE`;
    const docs = await tx.salesDocument.findMany({ where: { id: { in: ids } }, select: { id: true, type: true, status: true, customerId: true, date: true, totalTtc: true } });
    if (docs.length !== ids.length || docs.some((d) => d.type !== "INVOICE" || d.status !== "VALIDATED" || d.customerId !== input.customerId)) {
      throw new ActionError("CONFLICT", "errors.allocation_invoice_invalid", { allocations: ["errors.allocation_invoice_invalid"] });
    }
    if (docs.some((d) => d.date.getTime() > input.date.getTime())) throw new ActionError("CONFLICT", "errors.payment_before_invoice", { date: ["errors.payment_before_invoice"] });
    const balances = await invoiceBalances(tx, ids);
    for (const a of input.allocations) {
      if (new Decimal(a.amount).gt(balances.get(a.invoiceId)!.remaining)) throw new ActionError("CONFLICT", "errors.allocation_exceeds_remaining", { allocations: ["errors.allocation_exceeds_remaining"] });
    }

    let stampAmount = "0.00";
    let stampRate: string | null = null;
    let stampRuleStatus: string | null = null;
    let sessionId: string | null = null;
    if (input.method === "ESPECES") {
      // CGI art. 193: settling 20 000 DH or more between professionals in cash exposes the seller to a 6 % fine.
      if (customer.kind === "COMPANY" && docs.some((d) => new Decimal(d.totalTtc.toString()).gte(CASH_LIMIT_MAD)) && !input.acknowledgeCashLimit) {
        throw new ActionError("CONFLICT", "errors.cash_limit_ack_required", { acknowledgeCashLimit: ["errors.cash_limit_ack_required"] });
      }
      if (!(await isModuleEnabled(tx, "cash"))) throw new ActionError("CONFLICT", "errors.cash_module_required");
      if (!input.cashSessionId) throw new ActionError("CONFLICT", "errors.cash_session_required", { cashSessionId: ["errors.cash_session_required"] });
      sessionId = (await lockOpenSession(tx, input.cashSessionId)).id;
      const settings = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { cashStampExemption: true } });
      if (!settings?.cashStampExemption) {
        const rule = await getCashStampRule(tx, input.date);
        if (!rule) throw new ActionError("CONFLICT", "errors.stamp_rule_missing");
        stampRate = rule.ratePercent;
        stampRuleStatus = rule.status;
        stampAmount = cashStamp(input.amount, rule.ratePercent);
      }
    }

    let number: string;
    try {
      number = await nextNumber(tx, { docType: "PAYMENT_RECEIPT", fiscalYearId: await fiscalYearFor(tx, input.date), branchId: null, date: input.date });
    } catch (e) {
      if (e instanceof SequenceNotFoundError) throw new ActionError("CONFLICT", "errors.sequence_missing");
      throw e;
    }
    const memberId = ctx.membershipId || null;
    const p = await tx.payment.create({
      data: {
        tenantId: ctx.tenantId, number, date: input.date, customerId: input.customerId, method: input.method, amount: input.amount,
        stampAmount, stampRate, stampRuleStatus, reference: input.reference ?? null, bankName: input.bankName ?? null, dueDate: input.dueDate ?? null,
        cashSessionId: sessionId, cashLimitAcknowledged: input.method === "ESPECES" && input.acknowledgeCashLimit, notes: input.notes ?? null, createdById: memberId,
      },
      select: { id: true },
    });
    await tx.paymentAllocation.createMany({ data: input.allocations.map((a) => ({ tenantId: ctx.tenantId, paymentId: p.id, invoiceId: a.invoiceId, amount: a.amount })) });
    if (sessionId) {
      await tx.cashMovement.create({
        data: { tenantId: ctx.tenantId, sessionId, kind: "PAYMENT_IN", amount: new Decimal(input.amount).plus(stampAmount).toFixed(2), label: `${number} — ${customer.name}`, paymentId: p.id, createdById: memberId },
      });
    }
    await postPayment(tx, ctx.tenantId, p.id);
    const out = { id: p.id, number, stampAmount };
    await recordAudit(tx, ctx, { action: "sales.payment_create", entity: "payment", entityId: p.id, after: { ...out, method: input.method, amount: input.amount, allocations: input.allocations, cashLimitAcknowledged: input.acknowledgeCashLimit } });
    return out;
  },
};

const cancelInput = z.object({ id: z.uuid(), reason: z.string().trim().min(5, { message: "errors.reason_required" }).max(500) });
/** Cancels a payment (never deleted). Cash given back leaves the session, which must still be open. */
export const cancelPaymentSpec: ActionSpec<z.infer<typeof cancelInput>, { id: string }> = {
  permission: "sales.payments.cancel", module: "sales", input: cancelInput,
  handler: async ({ ctx, input, tx }) => {
    await tx.$queryRaw`SELECT id FROM payment WHERE id = ${input.id}::uuid FOR UPDATE`;
    const p = await tx.payment.findUnique({ where: { id: input.id } });
    if (!p) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (p.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.payment_not_cancellable");
    if (p.cashSessionId) {
      await lockOpenSession(tx, p.cashSessionId);
      const total = new Decimal(p.amount.toString()).plus(p.stampAmount.toString());
      if ((await expectedCash(tx, p.cashSessionId)).lt(total)) throw new ActionError("CONFLICT", "errors.cash_insufficient");
      await tx.cashMovement.create({
        data: { tenantId: ctx.tenantId, sessionId: p.cashSessionId, kind: "PAYMENT_CANCEL", amount: total.toFixed(2), label: `${p.number} — ${input.reason}`, paymentId: p.id, createdById: ctx.membershipId || null },
      });
    }
    await tx.payment.update({ where: { id: p.id }, data: { status: "CANCELLED", cancelReason: input.reason, cancelledAt: new Date(), cancelledById: ctx.membershipId || null } });
    await postPaymentCancel(tx, ctx.tenantId, p.id, casablancaToday());
    await recordAudit(tx, ctx, { action: "sales.payment_cancel", entity: "payment", entityId: p.id, before: { status: "VALIDATED" }, after: { status: "CANCELLED", reason: input.reason } });
    return { id: p.id };
  },
};

export type PaymentDetail = {
  id: string; number: string; date: Date; method: PaymentMethod; amount: string; stampAmount: string; stampRate: string | null; stampRuleStatus: string | null;
  total: string; reference: string | null; bankName: string | null; dueDate: Date | null; status: "VALIDATED" | "CANCELLED";
  cancelReason: string | null; cancelledAt: Date | null; notes: string | null; cashLimitAcknowledged: boolean; createdAt: Date; createdBy: string | null;
  cashSession: { id: string; registerCode: string } | null;
  customer: { id: string; name: string; ice: string | null };
  allocations: { invoiceId: string; invoiceNumber: string | null; amount: string }[];
};
export const getPaymentSpec: ActionSpec<z.infer<typeof idSchema>, PaymentDetail> = {
  permission: "sales.payments.view", module: "sales", input: idSchema,
  handler: async ({ input, tx }) => {
    const p = await tx.payment.findUnique({
      where: { id: input.id },
      include: { customer: true, allocations: { include: { invoice: { select: { number: true } } } }, cashSession: { include: { register: { select: { code: true } } } }, createdBy: { include: { user: { select: { name: true } } } } },
    });
    if (!p) throw new ActionError("NOT_FOUND", "errors.notFound");
    return {
      id: p.id, number: p.number, date: p.date, method: p.method, amount: money(p.amount.toString()), stampAmount: money(p.stampAmount.toString()),
      stampRate: p.stampRate?.toFixed(2) ?? null, stampRuleStatus: p.stampRuleStatus, total: money(new Decimal(p.amount.toString()).plus(p.stampAmount.toString())),
      reference: p.reference, bankName: p.bankName, dueDate: p.dueDate, status: p.status, cancelReason: p.cancelReason, cancelledAt: p.cancelledAt, notes: p.notes,
      cashLimitAcknowledged: p.cashLimitAcknowledged, createdAt: p.createdAt, createdBy: p.createdBy?.user.name ?? null,
      cashSession: p.cashSession ? { id: p.cashSession.id, registerCode: p.cashSession.register.code } : null,
      customer: { id: p.customer.id, name: p.customer.name, ice: p.customer.ice },
      allocations: p.allocations.map((a) => ({ invoiceId: a.invoiceId, invoiceNumber: a.invoice.number, amount: money(a.amount.toString()) })),
    };
  },
};

export const PAYMENTS_PAGE_SIZE = 25;
const listInput = z.object({
  page: z.coerce.number().int().min(1).default(1),
  customerId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
  method: z.preprocess((v) => (v === "" ? undefined : v), z.enum(PAYMENT_METHODS).optional()),
});
export const listPaymentsSpec: ActionSpec<z.infer<typeof listInput>, { total: number; pageSize: number; rows: { id: string; number: string; date: Date; customerName: string; method: PaymentMethod; amount: string; stampAmount: string; status: "VALIDATED" | "CANCELLED" }[] }> = {
  permission: "sales.payments.view", module: "sales", input: listInput,
  handler: async ({ input, tx }) => {
    const where = { ...(input.customerId ? { customerId: input.customerId } : {}), ...(input.method ? { method: input.method } : {}) };
    const total = await tx.payment.count({ where });
    const rows = await tx.payment.findMany({ where, orderBy: [{ date: "desc" }, { number: "desc" }], skip: (input.page - 1) * PAYMENTS_PAGE_SIZE, take: PAYMENTS_PAGE_SIZE, include: { customer: { select: { name: true } } } });
    return { total, pageSize: PAYMENTS_PAGE_SIZE, rows: rows.map((p) => ({ id: p.id, number: p.number, date: p.date, customerName: p.customer.name, method: p.method, amount: money(p.amount.toString()), stampAmount: money(p.stampAmount.toString()), status: p.status })) };
  },
};

/** What the payment form needs for a customer: invoices still due, stamp rate in force, cash rules. */
export const openInvoicesSpec: ActionSpec<{ customerId: string }, { customer: { kind: "COMPANY" | "INDIVIDUAL" }; invoices: InvoiceBalance[]; stamp: { ratePercent: string; status: string } | null; stampExempt: boolean; cashLimit: string }> = {
  permission: "sales.payments.create", module: "sales", input: z.object({ customerId: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: { kind: true } });
    if (!customer) throw new ActionError("NOT_FOUND", "errors.notFound");
    const ids = (await tx.salesDocument.findMany({ where: { customerId: input.customerId, type: "INVOICE", status: "VALIDATED" }, select: { id: true }, orderBy: { date: "asc" } })).map((d) => d.id);
    const balances = await invoiceBalances(tx, ids);
    const settings = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { cashStampExemption: true } });
    return {
      customer, invoices: ids.map((id) => balances.get(id)!).filter((b) => new Decimal(b.remaining).gt(0)),
      stamp: await getCashStampRule(tx, casablancaToday()), stampExempt: Boolean(settings?.cashStampExemption), cashLimit: CASH_LIMIT_MAD,
    };
  },
};

/** Balance and payments of one invoice (invoice page). */
export const getInvoiceBalanceSpec: ActionSpec<z.infer<typeof idSchema>, InvoiceBalance & { payments: { id: string; number: string; date: Date; method: PaymentMethod; amount: string; status: "VALIDATED" | "CANCELLED" }[] }> = {
  permission: "sales.payments.view", module: "sales", input: idSchema,
  handler: async ({ input, tx }) => {
    const b = (await invoiceBalances(tx, [input.id])).get(input.id);
    if (!b) throw new ActionError("NOT_FOUND", "errors.notFound");
    const allocs = await tx.paymentAllocation.findMany({ where: { invoiceId: input.id }, include: { payment: true }, orderBy: { payment: { date: "asc" } } });
    return { ...b, payments: allocs.map((a) => ({ id: a.paymentId, number: a.payment.number, date: a.payment.date, method: a.payment.method, amount: money(a.amount.toString()), status: a.payment.status })) };
  },
};

/** Customers that still owe something on a validated invoice (choice list of the payment form). */
export const paymentCustomersSpec: ActionSpec<Record<string, never>, { id: string; code: string; name: string }[]> = {
  permission: "sales.payments.create", module: "sales", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const invoices = await tx.salesDocument.findMany({ where: { type: "INVOICE", status: "VALIDATED" }, select: { id: true, customerId: true } });
    const balances = await invoiceBalances(tx, invoices.map((i) => i.id));
    const owing = new Set(invoices.filter((i) => new Decimal(balances.get(i.id)!.remaining).gt(0)).map((i) => i.customerId));
    const customers = await tx.customer.findMany({ where: { id: { in: [...owing] } }, select: { id: true, code: true, name: true }, orderBy: { name: "asc" } });
    return customers;
  },
};
