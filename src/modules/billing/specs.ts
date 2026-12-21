import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { currentUsage, getPlanForTenant, type LimitKey } from "@/platform/tenancy/limits";
import { casablancaToday } from "@/platform/fiscal/rates";

const LIMIT_KEYS: LimitKey[] = ["maxUsers", "maxBranches", "maxWarehouses"];

/** Everything the "Abonnement" page shows, read through RLS (own invoices and payments only). */
export const getSubscriptionSpec: ActionSpec<Record<string, never>, {
  plan: { code: string; name: unknown; priceMonthlyMad: string };
  usage: Record<LimitKey, { used: number; max: number | null }>;
  trialEndsAt: Date | null; paidUntil: Date | null;
  invoices: { id: string; number: string; kind: string; periodStart: Date; periodEnd: Date; issuedAt: Date; dueAt: Date; amountTtc: string; status: string; vatRuleStatus: string }[];
  payments: { id: string; invoiceId: string; method: string; reference: string; paidOn: Date; amount: string; status: string; rejectionReason: string | null; createdAt: Date }[];
  paymentInstructions: { legalName: string; bankName: string | null; rib: string | null } | null;
}> = {
  permission: "settings.subscription.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) => {
    const plan = await getPlanForTenant(tx, ctx.tenantId);
    const usage = {} as Record<LimitKey, { used: number; max: number | null }>;
    for (const k of LIMIT_KEYS) usage[k] = { used: await currentUsage(tx, ctx.tenantId, k), max: plan.limits[k] ?? null };
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { trialEndsAt: true, paidUntil: true } });
    const invoices = await tx.subscriptionInvoice.findMany({ orderBy: { issuedAt: "desc" }, take: 60 });
    const payments = await tx.subscriptionPayment.findMany({ orderBy: { createdAt: "desc" }, take: 60 });
    const settings = await tx.platformSetting.findUnique({ where: { id: 1 }, select: { legalName: true, bankName: true, rib: true } });
    return {
      plan: { code: plan.code, name: plan.name, priceMonthlyMad: plan.priceMonthlyMad.toFixed(2) },
      usage, trialEndsAt: tenant.trialEndsAt, paidUntil: tenant.paidUntil,
      invoices: invoices.map((i) => ({
        id: i.id, number: i.number, kind: i.kind, periodStart: i.periodStart, periodEnd: i.periodEnd, issuedAt: i.issuedAt, dueAt: i.dueAt,
        amountTtc: i.amountTtc.toFixed(2), status: i.status, vatRuleStatus: i.vatRuleStatus,
      })),
      payments: payments.map((p) => ({
        id: p.id, invoiceId: p.invoiceId, method: p.method, reference: p.reference, paidOn: p.paidOn, amount: p.amount.toFixed(2),
        status: p.status, rejectionReason: p.rejectionReason, createdAt: p.createdAt,
      })),
      paymentInstructions: settings,
    };
  },
};

const declareInput = z.object({
  invoiceId: z.uuid(),
  method: z.enum(["TRANSFER", "CHEQUE"]),
  reference: z.string().trim().min(3, { message: "errors.reference_required" }).max(100),
  paidOn: z.iso.date({ message: "errors.date_format" }),
  amount: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, { message: "errors.amount_format" }).refine((v) => Number(v) > 0, { message: "errors.amount_positive" }),
}).superRefine((v, c) => {
  if (new Date(`${v.paidOn}T00:00:00Z`).getTime() > casablancaToday().getTime()) c.addIssue({ code: "custom", path: ["paidOn"], message: "errors.date_future" });
});

/** The customer declares a transfer or cheque; the platform validates it (spec §8, manual validation). */
export const declarePaymentSpec: ActionSpec<z.output<typeof declareInput>, { id: string }> = {
  permission: "settings.subscription.update",
  input: declareInput as unknown as z.ZodType<z.output<typeof declareInput>>,
  // Declaring a payment must stay possible while read-only: it is how the company gets out of it.
  allowWhenReadOnly: true,
  handler: async ({ ctx, input, tx }) => {
    const invoice = await tx.subscriptionInvoice.findFirst({ where: { id: input.invoiceId, kind: "INVOICE" } });
    if (!invoice) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (invoice.status !== "ISSUED") throw new ActionError("CONFLICT", "errors.invoice_not_payable");
    const p = await tx.subscriptionPayment.create({
      data: {
        tenantId: ctx.tenantId, invoiceId: invoice.id, method: input.method, reference: input.reference,
        paidOn: new Date(`${input.paidOn}T00:00:00Z`), amount: input.amount, declaredBy: ctx.userId,
      },
    });
    await recordAudit(tx, ctx, { action: "billing.payment_declare", entity: "subscription_payment", entityId: p.id, after: { invoice: invoice.number, amount: input.amount, method: input.method, reference: input.reference } });
    return { id: p.id };
  },
};

/** One of the company's own invoices (RLS: another company's id gives NOT_FOUND). */
export const getInvoiceSpec: ActionSpec<{ id: string }, import("@/components/billing/invoice-document").InvoiceView> = {
  permission: "settings.subscription.view",
  input: z.object({ id: z.uuid() }),
  handler: async ({ tx, input }) => {
    const i = await tx.subscriptionInvoice.findUnique({ where: { id: input.id }, include: { creditedInvoice: { select: { number: true } } } });
    if (!i) throw new ActionError("NOT_FOUND", "errors.notFound");
    return toInvoiceView(i);
  },
};

export function toInvoiceView(i: {
  number: string; kind: string; status: string; creditedInvoice: { number: string } | null; planName: unknown; periodStart: Date; periodEnd: Date;
  issuedAt: Date; dueAt: Date; amountHt: { toFixed(n: number): string }; vatRate: { toFixed(n: number): string }; vatAmount: { toFixed(n: number): string };
  amountTtc: { toFixed(n: number): string }; vatRuleStatus: string; issuer: unknown; customer: unknown;
}) {
  return {
    number: i.number, kind: i.kind, status: i.status, creditedNumber: i.creditedInvoice?.number ?? null, planName: i.planName,
    periodStart: i.periodStart, periodEnd: i.periodEnd, issuedAt: i.issuedAt, dueAt: i.dueAt,
    amountHt: i.amountHt.toFixed(2), vatRate: i.vatRate.toFixed(2), vatAmount: i.vatAmount.toFixed(2), amountTtc: i.amountTtc.toFixed(2),
    vatRuleStatus: i.vatRuleStatus, issuer: i.issuer as Record<string, string | null>, customer: i.customer as Record<string, string | null>,
  };
}
