import { z } from "zod";
import { platformDb } from "../db";
import { isPlatformAdmin } from "../guard";
import { addOneMonth, computeInvoiceAmounts } from "./amounts";
import { nextPlatformNumber } from "./numbering";
import { casablancaToday } from "@/platform/fiscal/rates";
import { sendMail } from "@/platform/mail/mailer";
import { DEFAULT_MESSAGE, type ActionResult } from "@/platform/actions/errors";
import { isUniqueViolation } from "@/platform/db/errors";
import { Prisma } from "@/generated/prisma/client";

const DAY = 86_400_000;
/** An invoice is issued up to 7 days before its period starts. */
export const ISSUE_AHEAD_DAYS = 7;

export class PlatformSettingsMissingError extends Error {
  constructor() { super("Profil de la plateforme non renseigné : aucune facture ne peut être émise."); }
}

export type IssueOutcome = "issued" | "free" | "not_due" | "already_issued" | "skipped";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Issues the next due invoice of one tenant, in its own transaction. Idempotent per period. */
export async function issueInvoiceForTenant(tenantId: string, now: Date, adminUserId: string | null = null): Promise<IssueOutcome> {
  const issuer = await platformDb.platformSetting.findUnique({ where: { id: 1 } });
  if (!issuer?.ice || !issuer.rib) throw new PlatformSettingsMissingError();
  let mail: { to: string[]; number: string; ttc: string; dueAt: Date } | null = null;

  let outcome: IssueOutcome;
  try {
    outcome = await platformDb.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${tenantId}::uuid FOR UPDATE`;
      const t = await tx.tenant.findUnique({ where: { id: tenantId }, include: { plan: true, companyProfiles: true } });
      if (!t || t.status === "SUSPENDED") return "skipped";
      const start = casablancaToday(t.paidUntil ?? t.trialEndsAt ?? t.createdAt);
      if (start.getTime() > now.getTime() + ISSUE_AHEAD_DAYS * DAY) return "not_due";
      const end = addOneMonth(start);
      const existing = await tx.subscriptionInvoice.findFirst({ where: { tenantId, kind: "INVOICE", periodStart: start, status: { not: "CANCELLED" } }, select: { id: true } });
      if (existing) return "already_issued";

      if (t.plan.priceMonthlyMad.isZero()) {
        await tx.tenant.update({ where: { id: tenantId }, data: { paidUntil: end, status: t.status === "TRIAL" ? "ACTIVE" : t.status } });
        await tx.auditLog.create({ data: { tenantId, userId: adminUserId, action: "billing.free_period", entity: "tenant", entityId: tenantId, after: { periodStart: ymd(start), periodEnd: ymd(end), plan: t.plan.code } } });
        return "free";
      }

      const today = casablancaToday(now);
      const vat = await tx.taxRule.findFirst({
        where: { code: "VAT_20", status: { not: "RETIRED" }, effectiveFrom: { lte: today }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] },
        orderBy: { effectiveFrom: "desc" },
      });
      if (!vat) throw new Error("Règle de TVA VAT_20 introuvable dans le référentiel fiscal.");
      const amounts = computeInvoiceAmounts(t.plan.priceMonthlyMad, vat.ratePercent);
      const p = t.companyProfiles[0];
      const number = await nextPlatformNumber(tx, "INVOICE", today.getUTCFullYear());
      const dueAt = new Date(now.getTime() + issuer.invoiceDueDays * DAY);
      const issuerCopy = {
        legalName: issuer.legalName, ice: issuer.ice, taxId: issuer.taxId, rc: issuer.rc, rcCity: issuer.rcCity, tp: issuer.tp,
        address: issuer.address, city: issuer.city, email: issuer.email, phone: issuer.phone, bankName: issuer.bankName, rib: issuer.rib,
      };
      const inv = await tx.subscriptionInvoice.create({
        data: {
          tenantId, number, kind: "INVOICE", planCode: t.plan.code, planName: t.plan.name as Prisma.InputJsonValue,
          periodStart: start, periodEnd: end, issuedAt: now, dueAt, ...amounts, vatRate: vat.ratePercent,
          vatRuleId: vat.id, vatRuleStatus: vat.status, issuer: issuerCopy,
          customer: { legalName: p?.legalName ?? t.name, ice: p?.ice ?? null, ifNumber: p?.ifNumber ?? null, rcNumber: p?.rcNumber ?? null, rcCity: p?.rcCity ?? null, address: p?.address ?? null, city: p?.city ?? null },
        },
      });
      await tx.auditLog.create({ data: { tenantId, userId: adminUserId, action: "billing.invoice_issue", entity: "subscription_invoice", entityId: inv.id, after: { number, amountTtc: amounts.amountTtc.toFixed(2) } } });
      const admins = await tx.membership.findMany({ where: { tenantId, status: "ACTIVE", role: { key: "admin" } }, select: { user: { select: { email: true } } } });
      mail = { to: admins.map((a) => a.user.email), number, ttc: amounts.amountTtc.toFixed(2), dueAt };
      return "issued";
    });
  } catch (e) {
    // A concurrent run issued the same period first: the unique index makes this a no-op.
    if (isUniqueViolation(e)) return "already_issued";
    throw e;
  }
  if (mail) await notifyInvoice(mail);
  return outcome;
}

async function notifyInvoice(m: { to: string[]; number: string; ttc: string; dueAt: Date }) {
  const url = `${process.env.APP_URL ?? ""}/settings/subscription`;
  for (const to of m.to) {
    await sendMail({
      to, subject: `Facture d'abonnement ${m.number}`,
      text: `Votre facture d'abonnement ${m.number} d'un montant de ${m.ttc} MAD TTC est disponible.\nÉchéance : ${ymd(m.dueAt)}.\nConsultez-la et déclarez votre paiement : ${url}`,
      html: `<p>Votre facture d'abonnement <strong>${m.number}</strong> d'un montant de <strong>${m.ttc} MAD TTC</strong> est disponible.</p><p>Échéance : ${ymd(m.dueAt)}.</p><p><a href="${url}">Consulter la facture et déclarer votre paiement</a></p>`,
    }).catch((e) => console.error("[billing] email de facture", e));
  }
}

/** Runs the billing cycle for every tenant; one tenant's failure does not stop the others. */
export async function issueDueInvoices(adminUserId: string | null, now: Date): Promise<{ issued: number; free: number; errors: number }> {
  const tenants = await platformDb.tenant.findMany({ where: { status: { not: "SUSPENDED" } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const result = { issued: 0, free: 0, errors: 0 };
  for (const { id } of tenants) {
    try {
      const o = await issueInvoiceForTenant(id, now, adminUserId);
      if (o === "issued") result.issued++;
      if (o === "free") result.free++;
    } catch (e) {
      if (e instanceof PlatformSettingsMissingError) throw e;
      result.errors++;
      console.error(`[billing] entreprise ${id}`, e);
    }
  }
  return result;
}

const cancelSchema = z.object({ invoiceId: z.uuid(), reason: z.string().trim().min(5, { message: "errors.reason_required" }).max(500) });

/** Cancels an unpaid invoice by issuing a credit note for its full amount (the invoice itself never changes). */
export async function cancelInvoice(adminUserId: string, raw: unknown): Promise<ActionResult<{ creditNoteId: string }>> {
  if (!(await isPlatformAdmin(adminUserId))) return { ok: false, error: { code: "FORBIDDEN", messageKey: DEFAULT_MESSAGE.FORBIDDEN } };
  const parsed = cancelSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: { code: "VALIDATION", messageKey: DEFAULT_MESSAGE.VALIDATION, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> } };
  const { invoiceId, reason } = parsed.data;
  return platformDb.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM subscription_invoice WHERE id = ${invoiceId}::uuid FOR UPDATE`;
    const inv = rows.length ? await tx.subscriptionInvoice.findUnique({ where: { id: invoiceId } }) : null;
    if (!inv || inv.kind !== "INVOICE") return { ok: false as const, error: { code: "NOT_FOUND" as const, messageKey: DEFAULT_MESSAGE.NOT_FOUND } };
    const validated = await tx.subscriptionPayment.count({ where: { invoiceId, status: "VALIDATED" } });
    if (inv.status !== "ISSUED" || validated > 0) return { ok: false as const, error: { code: "CONFLICT" as const, messageKey: "errors.invoice_not_cancellable" } };
    const now = new Date();
    const number = await nextPlatformNumber(tx, "CREDIT", casablancaToday(now).getUTCFullYear());
    const credit = await tx.subscriptionInvoice.create({
      data: {
        tenantId: inv.tenantId, number, kind: "CREDIT_NOTE", creditedInvoiceId: inv.id, planCode: inv.planCode, planName: inv.planName as Prisma.InputJsonValue,
        periodStart: inv.periodStart, periodEnd: inv.periodEnd, issuedAt: now, dueAt: now,
        amountHt: inv.amountHt.neg(), vatRate: inv.vatRate, vatAmount: inv.vatAmount.neg(), amountTtc: inv.amountTtc.neg(),
        vatRuleId: inv.vatRuleId, vatRuleStatus: inv.vatRuleStatus, issuer: inv.issuer as Prisma.InputJsonValue, customer: inv.customer as Prisma.InputJsonValue, status: "ISSUED",
      },
    });
    await tx.subscriptionInvoice.update({ where: { id: inv.id }, data: { status: "CANCELLED" } });
    await tx.subscriptionPayment.updateMany({ where: { invoiceId, status: "DECLARED" }, data: { status: "REJECTED", decidedBy: adminUserId, decidedAt: now, rejectionReason: `Facture annulée par l'avoir ${number}` } });
    await tx.auditLog.create({ data: { tenantId: inv.tenantId, userId: adminUserId, action: "billing.invoice_cancel", entity: "subscription_invoice", entityId: inv.id, after: { creditNote: number, reason } } });
    return { ok: true as const, data: { creditNoteId: credit.id } };
  });
}
