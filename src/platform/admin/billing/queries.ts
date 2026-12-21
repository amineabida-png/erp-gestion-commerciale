import { platformDb } from "../db";
import type { SubscriptionInvoiceStatus } from "@/generated/prisma/client";
import { toInvoiceView } from "@/modules/billing/specs";

export const INVOICES_PAGE_SIZE = 30;

/** Declared payments waiting for a decision, oldest first. */
export async function listPendingPayments() {
  const rows = await platformDb.subscriptionPayment.findMany({
    where: { status: "DECLARED" }, orderBy: { createdAt: "asc" },
    include: {
      invoice: { select: { number: true, amountTtc: true, status: true, payments: { where: { status: "VALIDATED" }, select: { amount: true } } } },
      tenant: { select: { id: true, name: true } },
    },
  });
  return rows.map((p) => ({
    id: p.id, tenantId: p.tenant.id, tenantName: p.tenant.name, invoiceNumber: p.invoice.number, invoiceTtc: p.invoice.amountTtc.toFixed(2),
    invoiceStatus: p.invoice.status,
    invoiceRemaining: p.invoice.payments.reduce((r, x) => r.minus(x.amount), p.invoice.amountTtc).toFixed(2),
    method: p.method, reference: p.reference, paidOn: p.paidOn, amount: p.amount.toFixed(2), createdAt: p.createdAt,
  }));
}

export async function listInvoices(args: { status?: SubscriptionInvoiceStatus; page: number }) {
  const where = args.status ? { status: args.status } : {};
  const page = Math.max(1, args.page);
  const total = await platformDb.subscriptionInvoice.count({ where });
  const rows = await platformDb.subscriptionInvoice.findMany({
    where, orderBy: { issuedAt: "desc" }, skip: (page - 1) * INVOICES_PAGE_SIZE, take: INVOICES_PAGE_SIZE,
    include: { tenant: { select: { id: true, name: true } } },
  });
  return {
    total, page, pageSize: INVOICES_PAGE_SIZE,
    rows: rows.map((i) => ({
      id: i.id, number: i.number, kind: i.kind, status: i.status, tenantId: i.tenant.id, tenantName: i.tenant.name,
      issuedAt: i.issuedAt, dueAt: i.dueAt, amountTtc: i.amountTtc.toFixed(2),
    })),
  };
}

export async function getInvoiceForAdmin(id: string) {
  const i = await platformDb.subscriptionInvoice.findUnique({ where: { id }, include: { creditedInvoice: { select: { number: true } } } });
  return i ? toInvoiceView(i) : null;
}
