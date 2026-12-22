import { z } from "zod";
import { platformDb } from "../db";
import { isPlatformAdmin } from "../guard";
import { casablancaToday } from "@/platform/fiscal/rates";
import { sendMail } from "@/platform/mail/mailer";
import { DEFAULT_MESSAGE, type ActionErrorCode, type ActionResult } from "@/platform/actions/errors";
import { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;
const fail = (code: ActionErrorCode, messageKey: string = DEFAULT_MESSAGE[code], fieldErrors?: Record<string, string[]>): ActionResult<never> =>
  ({ ok: false, error: fieldErrors ? { code, messageKey, fieldErrors } : { code, messageKey } });
const validation = (e: z.ZodError) => fail("VALIDATION", DEFAULT_MESSAGE.VALIDATION, z.flattenError(e).fieldErrors as Record<string, string[]>);

/**
 * Marks the invoice PAID once validated payments cover its TTC, extends the paid period and activates the
 * company. Must run inside the transaction that validated the payment; the invoice row is locked so two
 * validations cannot both settle it.
 */
async function settleInvoice(tx: Tx, invoiceId: string, adminUserId: string): Promise<{ paid: boolean; tenantId: string; number: string }> {
  await tx.$queryRaw`SELECT id FROM subscription_invoice WHERE id = ${invoiceId}::uuid FOR UPDATE`;
  const inv = await tx.subscriptionInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (inv.status !== "ISSUED") return { paid: false, tenantId: inv.tenantId, number: inv.number };
  const sum = await tx.subscriptionPayment.aggregate({ where: { invoiceId, status: "VALIDATED" }, _sum: { amount: true } });
  if ((sum._sum.amount ?? new Prisma.Decimal(0)).lt(inv.amountTtc)) return { paid: false, tenantId: inv.tenantId, number: inv.number };
  const now = new Date();
  await tx.subscriptionInvoice.update({ where: { id: invoiceId }, data: { status: "PAID", paidAt: now } });
  const t = await tx.tenant.findUniqueOrThrow({ where: { id: inv.tenantId } });
  const paidUntil = t.paidUntil && t.paidUntil > inv.periodEnd ? t.paidUntil : inv.periodEnd;
  // A suspension or a manual read-only decided by the platform is not lifted by a payment.
  const status = t.status === "TRIAL" || t.status === "ACTIVE" ? "ACTIVE" : t.status;
  await tx.tenant.update({ where: { id: t.id }, data: { paidUntil, status } });
  await tx.auditLog.create({ data: { tenantId: t.id, userId: adminUserId, action: "billing.invoice_paid", entity: "subscription_invoice", entityId: invoiceId, after: { number: inv.number, paidUntil } } });
  return { paid: true, tenantId: t.id, number: inv.number };
}

const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

async function notifyTenantAdmins(tenantId: string, subject: string, text: string) {
  const admins = await platformDb.membership.findMany({ where: { tenantId, status: "ACTIVE", role: { key: "admin" } }, select: { user: { select: { email: true } } } });
  const url = `${process.env.APP_URL ?? ""}/settings/subscription`;
  for (const a of admins) {
    await sendMail({ to: a.user.email, subject, text: `${text}\n${url}`, html: `<p>${escapeHtml(text)}</p><p><a href="${url}">Voir mon abonnement</a></p>` })
      .catch((e) => console.error("[billing] email", e));
  }
}

const recordSchema = z.object({
  invoiceId: z.uuid(),
  method: z.enum(["TRANSFER", "CHEQUE"]),
  reference: z.string().trim().min(3, { message: "errors.reference_required" }).max(100),
  paidOn: z.iso.date({ message: "errors.date_format" }),
  amount: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, { message: "errors.amount_format" }).refine((v) => Number(v) > 0, { message: "errors.amount_positive" }),
}).superRefine((v, c) => {
  if (new Date(`${v.paidOn}T00:00:00Z`).getTime() > casablancaToday().getTime()) c.addIssue({ code: "custom", path: ["paidOn"], message: "errors.date_future" });
});

/** A payment received directly by the platform (cheque handed over, transfer seen on the account): validated at once. */
export async function recordPayment(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string; invoicePaid: boolean }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = recordSchema.safeParse(raw);
  if (!parsed.success) return validation(parsed.error);
  const input = parsed.data;
  const res = await platformDb.$transaction(async (tx) => {
    // Locked before the status check: a concurrent cancellation cannot leave a validated payment on a cancelled invoice.
    await tx.$queryRaw`SELECT id FROM subscription_invoice WHERE id = ${input.invoiceId}::uuid FOR UPDATE`;
    const inv = await tx.subscriptionInvoice.findUnique({ where: { id: input.invoiceId } });
    if (!inv || inv.kind !== "INVOICE") return fail("NOT_FOUND");
    if (inv.status !== "ISSUED") return fail("CONFLICT", "errors.invoice_not_payable");
    const now = new Date();
    const p = await tx.subscriptionPayment.create({
      data: {
        tenantId: inv.tenantId, invoiceId: inv.id, method: input.method, reference: input.reference, paidOn: new Date(`${input.paidOn}T00:00:00Z`),
        amount: input.amount, status: "VALIDATED", recordedByAdmin: true, decidedBy: adminUserId, decidedAt: now,
      },
    });
    await tx.auditLog.create({ data: { tenantId: inv.tenantId, userId: adminUserId, action: "billing.payment_record", entity: "subscription_payment", entityId: p.id, after: { invoice: inv.number, amount: input.amount, method: input.method, reference: input.reference } } });
    const s = await settleInvoice(tx, inv.id, adminUserId);
    return { ok: true as const, data: { id: p.id, invoicePaid: s.paid, tenantId: inv.tenantId, number: inv.number } };
  });
  if (!res.ok) return res;
  if (res.data.invoicePaid) await notifyTenantAdmins(res.data.tenantId, `Facture ${res.data.number} réglée`, `Votre paiement a été enregistré : la facture ${res.data.number} est réglée.`);
  return { ok: true, data: { id: res.data.id, invoicePaid: res.data.invoicePaid } };
}

const decideSchema = z.discriminatedUnion("decision", [
  z.object({ paymentId: z.uuid(), decision: z.literal("VALIDATE") }),
  z.object({ paymentId: z.uuid(), decision: z.literal("REJECT"), reason: z.string({ message: "errors.reason_required" }).trim().min(5, { message: "errors.reason_required" }).max(500) }),
]);

/** Validates or rejects a declared payment. The payment row is locked: a second decision gets CONFLICT. */
export async function decidePayment(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string; invoicePaid: boolean }>> {
  if (!(await isPlatformAdmin(adminUserId))) return fail("FORBIDDEN");
  const parsed = decideSchema.safeParse(raw);
  if (!parsed.success) return validation(parsed.error);
  const input = parsed.data;
  const res = await platformDb.$transaction(async (tx) => {
    // Lock order everywhere: invoice, then payment (same as cancelInvoice), so concurrent decisions never deadlock.
    const target = await tx.subscriptionPayment.findUnique({ where: { id: input.paymentId }, select: { invoiceId: true } });
    if (!target) return fail("NOT_FOUND");
    await tx.$queryRaw`SELECT id FROM subscription_invoice WHERE id = ${target.invoiceId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM subscription_payment WHERE id = ${input.paymentId}::uuid FOR UPDATE`;
    const p = await tx.subscriptionPayment.findUniqueOrThrow({ where: { id: input.paymentId }, include: { invoice: { select: { number: true, status: true } } } });
    if (p.status !== "DECLARED") return fail("CONFLICT", "errors.payment_already_decided");
    // Validating money on a paid or cancelled invoice would record an overpayment silently: the platform rejects it instead.
    if (input.decision === "VALIDATE" && p.invoice.status !== "ISSUED") return fail("CONFLICT", "errors.invoice_not_payable");
    const now = new Date();
    if (input.decision === "REJECT") {
      await tx.subscriptionPayment.update({ where: { id: p.id }, data: { status: "REJECTED", decidedBy: adminUserId, decidedAt: now, rejectionReason: input.reason } });
      await tx.auditLog.create({ data: { tenantId: p.tenantId, userId: adminUserId, action: "billing.payment_reject", entity: "subscription_payment", entityId: p.id, after: { reason: input.reason } } });
      return { ok: true as const, data: { id: p.id, invoicePaid: false, tenantId: p.tenantId, number: p.invoice.number, rejected: input.reason } };
    }
    await tx.subscriptionPayment.update({ where: { id: p.id }, data: { status: "VALIDATED", decidedBy: adminUserId, decidedAt: now } });
    await tx.auditLog.create({ data: { tenantId: p.tenantId, userId: adminUserId, action: "billing.payment_validate", entity: "subscription_payment", entityId: p.id, after: { amount: p.amount.toFixed(2) } } });
    const s = await settleInvoice(tx, p.invoiceId, adminUserId);
    return { ok: true as const, data: { id: p.id, invoicePaid: s.paid, tenantId: p.tenantId, number: p.invoice.number, rejected: null as string | null } };
  });
  if (!res.ok) return res;
  const d = res.data;
  if (d.rejected) await notifyTenantAdmins(d.tenantId, `Paiement refusé (facture ${d.number})`, `Votre déclaration de paiement pour la facture ${d.number} a été refusée. Motif : ${d.rejected}`);
  else await notifyTenantAdmins(d.tenantId, `Paiement validé (facture ${d.number})`, d.invoicePaid ? `Votre paiement est validé : la facture ${d.number} est réglée.` : `Votre paiement est validé ; il reste un solde à régler sur la facture ${d.number}.`);
  return { ok: true, data: { id: d.id, invoicePaid: d.invoicePaid } };
}
