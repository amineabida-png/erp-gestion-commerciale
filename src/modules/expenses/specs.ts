import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { casablancaToday, getApplicableVatRates } from "@/platform/fiscal/rates";
import { madAmountSchema } from "@/lib/money";
import { idSchema, optionalText } from "@/modules/settings/shared";
import { lockOpenSession } from "@/modules/cash/specs";
import { postExpense } from "@/modules/accounting/posting";
import { allocateNumber, cashOut, cashPaidToSupplier, SUPPLIER_CASH_LIMIT_MAD, SUPPLIER_PAYMENT_METHODS } from "@/modules/purchases/payments/specs";
import type { PaymentMethod } from "@/generated/prisma/client";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_KEYS, type ExpenseCategory } from "./categories";

export const EXPENSES_PAGE_SIZE = 30;
const money = (d: Decimal.Value) => new Decimal(d).toFixed(2);
const isoDate = z.iso.date({ message: "errors.date_format" }).transform((v) => new Date(`${v}T00:00:00Z`));
const optionalUuid = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional());
const flag = (dflt: boolean) => z.preprocess((v) => (v === undefined ? dflt : v === true || v === "true" || v === "on"), z.boolean());

const createInput = z.object({
  date: isoDate,
  category: z.enum(EXPENSE_CATEGORY_KEYS as [ExpenseCategory, ...ExpenseCategory[]], { message: "errors.required" }),
  label: z.string().trim().min(2, { message: "errors.required" }).max(200),
  supplierId: optionalUuid,
  payee: optionalText(200),
  amountHt: madAmountSchema().refine((v) => Number(v) > 0, { message: "errors.amount_positive" }),
  vatCode: z.string().trim().min(1, { message: "errors.vat_code_invalid" }).max(40),
  vatRecoverable: flag(true),
  method: z.enum(SUPPLIER_PAYMENT_METHODS, { message: "errors.required" }),
  reference: optionalText(100),
  cashSessionId: optionalUuid,
  acknowledgeCashLimit: flag(false),
});
type CreateInput = z.output<typeof createInput>;

/**
 * Records an expense paid on the spot: VAT from the rate in force on its date, cash out of an open session for a cash
 * expense (confirmation above 5 000 DH a day for the same supplier, CGI art. 11-II and 106-II), entry generated.
 */
export const createExpenseSpec: ActionSpec<CreateInput, { id: string; number: string }> = {
  permission: "expenses.expenses.create", module: "expenses", input: createInput as unknown as z.ZodType<CreateInput>,
  handler: async ({ ctx, input, tx }) => {
    if (input.date.getTime() > casablancaToday().getTime()) throw new ActionError("VALIDATION", "errors.date_future", { date: ["errors.date_future"] });
    if (input.supplierId) {
      const s = await tx.supplier.findUnique({ where: { id: input.supplierId }, select: { id: true } });
      if (!s) throw new ActionError("NOT_FOUND", "errors.notFound", { supplierId: ["errors.notFound"] });
    }
    const rate = (await getApplicableVatRates(tx, input.date)).find((r) => r.code === input.vatCode);
    if (!rate) throw new ActionError("VALIDATION", "errors.validation", { vatCode: ["errors.vat_code_invalid"] });
    const ht = new Decimal(input.amountHt);
    const vat = ht.times(rate.ratePercent).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const ttc = ht.plus(vat);
    let sessionId: string | null = null;
    if (input.method === "ESPECES") {
      let already = new Decimal(0);
      if (input.supplierId) {
        await tx.$queryRaw`SELECT id FROM supplier WHERE id = ${input.supplierId}::uuid FOR UPDATE`;
        already = await cashPaidToSupplier(tx, input.supplierId, input.date);
      }
      if (already.plus(ttc).gt(SUPPLIER_CASH_LIMIT_MAD) && !input.acknowledgeCashLimit) {
        throw new ActionError("CONFLICT", "errors.supplier_cash_limit_ack_required", { acknowledgeCashLimit: ["errors.supplier_cash_limit_ack_required"] });
      }
      sessionId = await cashOut(tx, input.cashSessionId, ttc);
    }
    const number = await allocateNumber(tx, "EXPENSE", input.date);
    const memberId = ctx.membershipId || null;
    const x = await tx.expense.create({
      data: {
        tenantId: ctx.tenantId, number, date: input.date, category: input.category, accountCode: EXPENSE_CATEGORIES[input.category],
        supplierId: input.supplierId ?? null, payee: input.payee ?? null, label: input.label, amountHt: ht.toFixed(2), vatCode: input.vatCode,
        vatRate: rate.ratePercent, vatAmount: vat.toFixed(2), vatRecoverable: input.vatRecoverable, totalTtc: ttc.toFixed(2), method: input.method,
        reference: input.reference ?? null, cashSessionId: sessionId, cashLimitAcknowledged: input.method === "ESPECES" && input.acknowledgeCashLimit, createdById: memberId,
      },
      select: { id: true },
    });
    if (sessionId) {
      await tx.cashMovement.create({ data: { tenantId: ctx.tenantId, sessionId, kind: "EXPENSE_PAID", amount: ttc.toFixed(2), label: `${number} — ${input.label}`.slice(0, 200), expenseId: x.id, createdById: memberId } });
    }
    await postExpense(tx, ctx.tenantId, x.id);
    await recordAudit(tx, ctx, { action: "expense.create", entity: "expense", entityId: x.id, after: { number, category: input.category, totalTtc: ttc.toFixed(2), method: input.method } });
    return { id: x.id, number };
  },
};

const cancelInput = z.object({ id: z.uuid(), reason: z.string().trim().min(5, { message: "errors.reason_required" }).max(500) });
export const cancelExpenseSpec: ActionSpec<z.infer<typeof cancelInput>, { id: string }> = {
  permission: "expenses.expenses.cancel", module: "expenses", input: cancelInput,
  handler: async ({ ctx, input, tx }) => {
    await tx.$queryRaw`SELECT id FROM expense WHERE id = ${input.id}::uuid FOR UPDATE`;
    const x = await tx.expense.findUnique({ where: { id: input.id } });
    if (!x) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (x.status !== "VALIDATED") throw new ActionError("CONFLICT", "errors.expense_not_cancellable");
    if (x.cashSessionId) {
      await lockOpenSession(tx, x.cashSessionId);
      await tx.cashMovement.create({ data: { tenantId: ctx.tenantId, sessionId: x.cashSessionId, kind: "EXPENSE_CANCEL", amount: x.totalTtc.toString(), label: `${x.number} — ${input.reason}`.slice(0, 200), expenseId: x.id, createdById: ctx.membershipId || null } });
    }
    await tx.expense.update({ where: { id: x.id }, data: { status: "CANCELLED", cancelReason: input.reason, cancelledAt: new Date(), cancelledById: ctx.membershipId || null } });
    await postExpense(tx, ctx.tenantId, x.id, casablancaToday());
    await recordAudit(tx, ctx, { action: "expense.cancel", entity: "expense", entityId: x.id, before: { status: "VALIDATED" }, after: { status: "CANCELLED", reason: input.reason } });
    return { id: x.id };
  },
};

const listInput = z.object({
  category: z.preprocess((v) => (v === "" ? undefined : v), z.enum(EXPENSE_CATEGORY_KEYS as [ExpenseCategory, ...ExpenseCategory[]]).optional()),
  page: z.preprocess((v) => (v === "" || v === undefined ? 1 : v), z.coerce.number().int().min(1).max(10_000)),
});
export type ExpenseRow = { id: string; number: string; date: Date; category: string; label: string; payee: string | null; totalTtc: string; method: PaymentMethod; status: "VALIDATED" | "CANCELLED" };
export const listExpensesSpec: ActionSpec<z.infer<typeof listInput>, { total: number; pageSize: number; rows: ExpenseRow[] }> = {
  permission: "expenses.expenses.view", module: "expenses", input: listInput,
  handler: async ({ input, tx }) => {
    const where = input.category ? { category: input.category } : {};
    const total = await tx.expense.count({ where });
    const rows = await tx.expense.findMany({ where, orderBy: [{ date: "desc" }, { number: "desc" }], skip: (input.page - 1) * EXPENSES_PAGE_SIZE, take: EXPENSES_PAGE_SIZE, include: { supplier: { select: { name: true } } } });
    return {
      total, pageSize: EXPENSES_PAGE_SIZE,
      rows: rows.map((r) => ({ id: r.id, number: r.number, date: r.date, category: r.category, label: r.label, payee: r.supplier?.name ?? r.payee, totalTtc: money(r.totalTtc.toString()), method: r.method, status: r.status })),
    };
  },
};

export type ExpenseDetail = ExpenseRow & {
  accountCode: string; supplierId: string | null; amountHt: string; vatRate: string; vatAmount: string; vatRecoverable: boolean; reference: string | null;
  cashLimitAcknowledged: boolean; attachmentName: string | null; cancelReason: string | null; cancelledAt: Date | null;
};
export const getExpenseSpec: ActionSpec<z.infer<typeof idSchema>, ExpenseDetail> = {
  permission: "expenses.expenses.view", module: "expenses", input: idSchema,
  handler: async ({ input, tx }) => {
    const x = await tx.expense.findUnique({ where: { id: input.id }, include: { supplier: { select: { name: true } } } });
    if (!x) throw new ActionError("NOT_FOUND", "errors.notFound");
    return {
      id: x.id, number: x.number, date: x.date, category: x.category, label: x.label, payee: x.supplier?.name ?? x.payee, totalTtc: money(x.totalTtc.toString()),
      method: x.method, status: x.status, accountCode: x.accountCode, supplierId: x.supplierId, amountHt: money(x.amountHt.toString()), vatRate: x.vatRate.toFixed(2),
      vatAmount: money(x.vatAmount.toString()), vatRecoverable: x.vatRecoverable, reference: x.reference, cashLimitAcknowledged: x.cashLimitAcknowledged,
      attachmentName: x.attachmentName, cancelReason: x.cancelReason, cancelledAt: x.cancelledAt,
    };
  },
};

/** Choices for the expense form: active suppliers, VAT rates in force, open cash sessions. */
export const expenseOptionsSpec: ActionSpec<Record<string, never>, { suppliers: { id: string; name: string }[]; vatRates: { code: string; label: Record<string, string>; ratePercent: string }[]; sessions: { id: string; registerCode: string }[] }> = {
  permission: "expenses.expenses.create", module: "expenses", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const suppliers = await tx.supplier.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 5000 });
    const vatRates = (await getApplicableVatRates(tx, casablancaToday())).map((r) => ({ code: r.code, label: r.label, ratePercent: r.ratePercent }));
    const sessions = (await tx.cashSession.findMany({ where: { status: "OPEN" }, include: { register: { select: { code: true } } } })).map((s) => ({ id: s.id, registerCode: s.register.code }));
    return { suppliers, vatRates, sessions };
  },
};
