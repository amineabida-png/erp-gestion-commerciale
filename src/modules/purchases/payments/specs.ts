import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { nextNumber, SequenceNotFoundError } from "@/platform/sequences/sequences";
import { isModuleEnabled } from "@/platform/tenancy/modules";
import { madAmountSchema } from "@/lib/money";
import { idSchema, optionalText } from "@/modules/settings/shared";
import { expectedCash, lockOpenSession } from "@/modules/cash/specs";
import { postSupplierPayment } from "@/modules/accounting/posting";
import type { PaymentMethod } from "@/generated/prisma/client";

/** Methods for new supplier payments and expenses (no card for now, owner's decision of 24/12/2026). */
export const SUPPLIER_PAYMENT_METHODS = ["VIREMENT", "CHEQUE", "EFFET", "ESPECES"] as const;
const NEEDS_REFERENCE: readonly PaymentMethod[] = ["CHEQUE", "EFFET", "VIREMENT"];
/**
 * CGI art. 11-II: expenses paid in cash are deductible up to 5 000 DH per day and per supplier (50 000 DH a month);
 * art. 106-II: beyond it, the VAT on the purchase is not deductible. The payment stays possible once confirmed.
 */
export const SUPPLIER_CASH_LIMIT_MAD = 5000;
export const PAYMENTS_PAGE_SIZE = 30;

const money = (d: Decimal.Value) => new Decimal(d).toFixed(2);
const isoDate = z.iso.date({ message: "errors.date_format" }).transform((v) => new Date(`${v}T00:00:00Z`));
const optionalDate = z.preprocess((v) => (v === "" || v === null ? undefined : v), isoDate.optional());
const optionalUuid = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional());
const flag = z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean());

export async function fiscalYearFor(tx: Tx, date: Date) {
  const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: date }, endDate: { gte: date } }, select: { id: true, status: true } });
  if (!fy) throw new ActionError("CONFLICT", "errors.fiscal_year_missing");
  if (fy.status !== "OPEN") throw new ActionError("CONFLICT", "errors.fiscal_year_closed");
  return fy.id;
}

export async function allocateNumber(tx: Tx, docType: "SUPPLIER_PAYMENT" | "EXPENSE", date: Date) {
  try {
    return await nextNumber(tx, { docType, fiscalYearId: await fiscalYearFor(tx, date), branchId: null, date });
  } catch (e) {
    if (e instanceof SequenceNotFoundError) throw new ActionError("CONFLICT", "errors.sequence_missing");
    throw e;
  }
}

/** Cash already paid to a supplier that day (validated supplier payments and cash expenses). */
export async function cashPaidToSupplier(tx: Tx, supplierId: string, date: Date) {
  const p = await tx.supplierPayment.aggregate({ where: { supplierId, date, method: "ESPECES", status: "VALIDATED" }, _sum: { amount: true } });
  const x = await tx.expense.aggregate({ where: { supplierId, date, method: "ESPECES", status: "VALIDATED" }, _sum: { totalTtc: true } });
  return new Decimal(p._sum.amount?.toString() ?? 0).plus(x._sum.totalTtc?.toString() ?? 0);
}

/** Opens (locks) the cash session a cash payment comes out of; refuses when the cash module is off or the cash is short. */
export async function cashOut(tx: Tx, sessionId: string | undefined, amount: Decimal.Value) {
  if (!(await isModuleEnabled(tx, "cash"))) throw new ActionError("CONFLICT", "errors.cash_module_required");
  if (!sessionId) throw new ActionError("CONFLICT", "errors.cash_session_required", { cashSessionId: ["errors.cash_session_required"] });
  const s = await lockOpenSession(tx, sessionId);
  if ((await expectedCash(tx, s.id)).lt(amount)) throw new ActionError("CONFLICT", "errors.cash_insufficient");
  return s.id;
}

export type SupplierInvoiceBalance = { id: string; number: string | null; supplierReference: string | null; date: Date; dueDate: Date | null; totalTtc: string; credited: string; paid: string; remaining: string; status: "UNPAID" | "PARTIAL" | "PAID" };

/** Balance of validated supplier invoices: TTC − validated supplier credit notes drawn from them − validated payments. */
export async function supplierInvoiceBalances(tx: Tx, invoiceIds: string[]): Promise<Map<string, SupplierInvoiceBalance>> {
  const out = new Map<string, SupplierInvoiceBalance>();
  if (!invoiceIds.length) return out;
  const invoices = await tx.purchaseDocument.findMany({ where: { id: { in: invoiceIds }, type: "INVOICE", status: "VALIDATED" }, select: { id: true, number: true, supplierReference: true, date: true, dueDate: true, totalTtc: true } });
  const credits = await tx.purchaseDocument.groupBy({ by: ["sourceDocumentId"], where: { type: "CREDIT_NOTE", status: "VALIDATED", sourceDocumentId: { in: invoiceIds } }, _sum: { totalTtc: true } });
  const allocs = await tx.supplierPaymentAllocation.groupBy({ by: ["invoiceId"], where: { invoiceId: { in: invoiceIds }, payment: { status: "VALIDATED" } }, _sum: { amount: true } });
  const credited = new Map(credits.map((c) => [c.sourceDocumentId!, new Decimal(c._sum.totalTtc?.toString() ?? 0)]));
  const paid = new Map(allocs.map((a) => [a.invoiceId, new Decimal(a._sum.amount?.toString() ?? 0)]));
  for (const i of invoices) {
    const total = new Decimal(i.totalTtc.toString());
    const c = credited.get(i.id) ?? new Decimal(0);
    const p = paid.get(i.id) ?? new Decimal(0);
    const remaining = total.minus(c).minus(p);
    const status = remaining.lte(0) ? "PAID" : p.gt(0) || c.gt(0) ? "PARTIAL" : "UNPAID";
    out.set(i.id, { id: i.id, number: i.number, supplierReference: i.supplierReference, date: i.date, dueDate: i.dueDate, totalTtc: money(total), credited: money(c), paid: money(p), remaining: money(remaining), status });
  }
  return out;
}

const createInput = z.object({
  supplierId: z.uuid(),
  date: isoDate,
  method: z.enum(SUPPLIER_PAYMENT_METHODS, { message: "errors.required" }),
  amount: madAmountSchema().refine((v) => Number(v) > 0, { message: "errors.amount_positive" }),
  reference: optionalText(100),
  bankName: optionalText(100),
  dueDate: optionalDate,
  cashSessionId: optionalUuid,
  acknowledgeCashLimit: flag,
  notes: optionalText(500),
  allocations: z.array(z.object({ invoiceId: z.uuid(), amount: madAmountSchema().refine((v) => Number(v) > 0, { message: "errors.amount_positive" }) })).min(1, { message: "errors.allocation_required" }).max(50),
}).superRefine((v, c) => {
  if (NEEDS_REFERENCE.includes(v.method) && !v.reference) c.addIssue({ code: "custom", path: ["reference"], message: "errors.reference_required" });
  if (new Set(v.allocations.map((a) => a.invoiceId)).size !== v.allocations.length) c.addIssue({ code: "custom", path: ["allocations"], message: "errors.allocation_duplicate" });
});
type CreateInput = z.output<typeof createInput>;

/** Records a supplier payment: invoices locked, allocations within each balance, cash out of an open session, entry. */
export const createSupplierPaymentSpec: ActionSpec<CreateInput, { id: string; number: string }> = {
  permission: "purchases.payments.create", module: "purchases", input: createInput as unknown as z.ZodType<CreateInput>,
  handler: async ({ ctx, input, tx }) => {
    if (input.date.getTime() > casablancaToday().getTime()) throw new ActionError("VALIDATION", "errors.date_future", { date: ["errors.date_future"] });
    const sum = input.allocations.reduce((a, l) => a.plus(l.amount), new Decimal(0));
    if (!sum.equals(input.amount)) throw new ActionError("VALIDATION", "errors.allocation_sum_mismatch", { amount: ["errors.allocation_sum_mismatch"] });
    const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) throw new ActionError("NOT_FOUND", "errors.notFound");
    const ids = input.allocations.map((a) => a.invoiceId).sort();
    for (const id of ids) await tx.$queryRaw`SELECT id FROM purchase_document WHERE id = ${id}::uuid FOR UPDATE`;
    const docs = await tx.purchaseDocument.findMany({ where: { id: { in: ids } }, select: { id: true, type: true, status: true, supplierId: true, date: true } });
    if (docs.length !== ids.length || docs.some((d) => d.type !== "INVOICE" || d.status !== "VALIDATED" || d.supplierId !== input.supplierId)) {
      throw new ActionError("CONFLICT", "errors.allocation_invoice_invalid", { allocations: ["errors.allocation_invoice_invalid"] });
    }
    if (docs.some((d) => d.date.getTime() > input.date.getTime())) throw new ActionError("CONFLICT", "errors.payment_before_invoice", { date: ["errors.payment_before_invoice"] });
    const balances = await supplierInvoiceBalances(tx, ids);
    for (const a of input.allocations) {
      if (new Decimal(a.amount).gt(balances.get(a.invoiceId)!.remaining)) throw new ActionError("CONFLICT", "errors.allocation_exceeds_remaining", { allocations: ["errors.allocation_exceeds_remaining"] });
    }
    let sessionId: string | null = null;
    if (input.method === "ESPECES") {
      // Serialise cash payments to the same supplier: the daily total is read and written under the supplier row lock.
      await tx.$queryRaw`SELECT id FROM supplier WHERE id = ${input.supplierId}::uuid FOR UPDATE`;
      const today = await cashPaidToSupplier(tx, input.supplierId, input.date);
      if (today.plus(input.amount).gt(SUPPLIER_CASH_LIMIT_MAD) && !input.acknowledgeCashLimit) {
        throw new ActionError("CONFLICT", "errors.supplier_cash_limit_ack_required", { acknowledgeCashLimit: ["errors.supplier_cash_limit_ack_required"] });
      }
      sessionId = await cashOut(tx, input.cashSessionId, input.amount);
    }
    const number = await allocateNumber(tx, "SUPPLIER_PAYMENT", input.date);
    const memberId = ctx.membershipId || null;
    const p = await tx.supplierPayment.create({
      data: {
        tenantId: ctx.tenantId, number, date: input.date, supplierId: input.supplierId, method: input.method, amount: input.amount,
        reference: input.reference ?? null, bankName: input.bankName ?? null, dueDate: input.dueDate ?? null, cashSessionId: sessionId,
        cashLimitAcknowledged: input.method === "ESPECES" && input.acknowledgeCashLimit, notes: input.notes ?? null, createdById: memberId,
      },
      select: { id: true },
    });
    await tx.supplierPaymentAllocation.createMany({ data: input.allocations.map((a) => ({ tenantId: ctx.tenantId, paymentId: p.id, invoiceId: a.invoiceId, amount: a.amount })) });
    if (sessionId) {
      await tx.cashMovement.create({ data: { tenantId: ctx.tenantId, sessionId, kind: "SUPPLIER_PAYMENT", amount: input.amount, label: `${number} — ${supplier.name}`, supplierPaymentId: p.id, createdById: memberId } });
    }
    await postSupplierPayment(tx, ctx.tenantId, p.id);
    await recordAudit(tx, ctx, { action: "purchases.payment_create", entity: "supplier_payment", entityId: p.id, after: { number, method: input.method, amount: input.amount, allocations: input.allocations, cashLimitAcknowledged: input.acknowledgeCashLimit } });
    return { id: p.id, number };
  },
};

const cancelInput = z.object({ id: z.uuid(), reason: z.string().trim().min(5, { message: "errors.reason_required" }).max(500) });
/** Cancels a supplier payment (never deleted): reversal entry; cash given back comes into the session, which must be open. */
export const cancelSupplierPaymentSpec: ActionSpec<z.infer<typeof cancelInput>, { id: string }> = {
  permission: "purchases.payments.cancel", module: "purchases", input: cancelInput,
  handler: async ({ ctx, input, tx }) => {
    await tx.$queryRaw`SELECT id FROM supplier_payment WHERE id = ${input.id}::uuid FOR UPDATE`;
    const p = await tx.supplierPayment.findUnique({ where: { id: input.id } });
    if (!p) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (p.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.payment_not_cancellable");
    if (p.cashSessionId) {
      await lockOpenSession(tx, p.cashSessionId);
      await tx.cashMovement.create({ data: { tenantId: ctx.tenantId, sessionId: p.cashSessionId, kind: "SUPPLIER_PAYMENT_CANCEL", amount: p.amount.toString(), label: `${p.number} — ${input.reason}`, supplierPaymentId: p.id, createdById: ctx.membershipId || null } });
    }
    await tx.supplierPayment.update({ where: { id: p.id }, data: { status: "CANCELLED", cancelReason: input.reason, cancelledAt: new Date(), cancelledById: ctx.membershipId || null } });
    await postSupplierPayment(tx, ctx.tenantId, p.id, casablancaToday());
    await recordAudit(tx, ctx, { action: "purchases.payment_cancel", entity: "supplier_payment", entityId: p.id, before: { status: "VALIDATED" }, after: { status: "CANCELLED", reason: input.reason } });
    return { id: p.id };
  },
};

const listInput = z.object({
  supplierId: optionalUuid,
  page: z.preprocess((v) => (v === "" || v === undefined ? 1 : v), z.coerce.number().int().min(1).max(10_000)),
});
export type SupplierPaymentRow = { id: string; number: string; date: Date; supplierName: string; method: PaymentMethod; amount: string; status: "VALIDATED" | "CANCELLED" };
export const listSupplierPaymentsSpec: ActionSpec<z.infer<typeof listInput>, { total: number; pageSize: number; rows: SupplierPaymentRow[] }> = {
  permission: "purchases.payments.view", module: "purchases", input: listInput,
  handler: async ({ input, tx }) => {
    const where = input.supplierId ? { supplierId: input.supplierId } : {};
    const total = await tx.supplierPayment.count({ where });
    const rows = await tx.supplierPayment.findMany({ where, orderBy: [{ date: "desc" }, { number: "desc" }], skip: (input.page - 1) * PAYMENTS_PAGE_SIZE, take: PAYMENTS_PAGE_SIZE, include: { supplier: { select: { name: true } } } });
    return { total, pageSize: PAYMENTS_PAGE_SIZE, rows: rows.map((r) => ({ id: r.id, number: r.number, date: r.date, supplierName: r.supplier.name, method: r.method, amount: money(r.amount.toString()), status: r.status })) };
  },
};

export type SupplierPaymentDetail = {
  id: string; number: string; date: Date; method: PaymentMethod; amount: string; reference: string | null; bankName: string | null; dueDate: Date | null;
  status: "VALIDATED" | "CANCELLED"; cancelReason: string | null; cancelledAt: Date | null; notes: string | null; cashLimitAcknowledged: boolean;
  supplier: { id: string; name: string; ice: string | null }; allocations: { invoiceId: string; invoiceNumber: string | null; supplierReference: string | null; amount: string }[];
};
export const getSupplierPaymentSpec: ActionSpec<z.infer<typeof idSchema>, SupplierPaymentDetail> = {
  permission: "purchases.payments.view", module: "purchases", input: idSchema,
  handler: async ({ input, tx }) => {
    const p = await tx.supplierPayment.findUnique({ where: { id: input.id }, include: { supplier: true, allocations: { include: { invoice: { select: { number: true, supplierReference: true } } } } } });
    if (!p) throw new ActionError("NOT_FOUND", "errors.notFound");
    return {
      id: p.id, number: p.number, date: p.date, method: p.method, amount: money(p.amount.toString()), reference: p.reference, bankName: p.bankName, dueDate: p.dueDate,
      status: p.status, cancelReason: p.cancelReason, cancelledAt: p.cancelledAt, notes: p.notes, cashLimitAcknowledged: p.cashLimitAcknowledged,
      supplier: { id: p.supplier.id, name: p.supplier.name, ice: p.supplier.ice },
      allocations: p.allocations.map((a) => ({ invoiceId: a.invoiceId, invoiceNumber: a.invoice.number, supplierReference: a.invoice.supplierReference, amount: money(a.amount.toString()) })),
    };
  },
};

/** Validated invoices of a supplier still to pay (oldest first), for the payment form. */
export const listSupplierOpenInvoicesSpec: ActionSpec<{ supplierId: string }, SupplierInvoiceBalance[]> = {
  permission: "purchases.payments.view", module: "purchases", input: z.object({ supplierId: z.uuid() }),
  handler: async ({ input, tx }) => {
    const ids = (await tx.purchaseDocument.findMany({ where: { supplierId: input.supplierId, type: "INVOICE", status: "VALIDATED" }, select: { id: true }, orderBy: { date: "asc" } })).map((d) => d.id);
    const b = await supplierInvoiceBalances(tx, ids);
    return ids.map((id) => b.get(id)!).filter((x) => new Decimal(x.remaining).gt(0));
  },
};

/** Suppliers with at least one validated invoice not fully paid, for the payment form (read under the payment permission). */
export const paymentSuppliersSpec: ActionSpec<Record<string, never>, { id: string; code: string; name: string }[]> = {
  permission: "purchases.payments.create", module: "purchases", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const invoices = await tx.purchaseDocument.findMany({ where: { type: "INVOICE", status: "VALIDATED" }, select: { id: true, supplierId: true } });
    const balances = await supplierInvoiceBalances(tx, invoices.map((i) => i.id));
    const owing = new Set(invoices.filter((i) => new Decimal(balances.get(i.id)?.remaining ?? 0).gt(0)).map((i) => i.supplierId));
    if (!owing.size) return [];
    return tx.supplier.findMany({ where: { id: { in: [...owing] } }, select: { id: true, code: true, name: true }, orderBy: { name: "asc" } });
  },
};

/** Open cash sessions a cash supplier payment can come out of. */
export const paymentSessionsSpec: ActionSpec<Record<string, never>, { id: string; label: string }[]> = {
  permission: "purchases.payments.create", module: "purchases", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const ss = await tx.cashSession.findMany({ where: { status: "OPEN" }, include: { register: { select: { code: true, name: true } } }, orderBy: { openedAt: "asc" } });
    return ss.map((s) => ({ id: s.id, label: `${s.register.code} — ${s.register.name}` }));
  },
};
