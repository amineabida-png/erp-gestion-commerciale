import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { casablancaToday } from "@/platform/fiscal/rates";
import { isModuleEnabled } from "@/platform/tenancy/modules";

export type Dashboard = {
  /** Sales excl. tax, credit notes deducted (validated documents only). null = no right or module off. */
  sales: { monthHt: string; yearHt: string; byMonth: { month: string; ht: string }[] } | null;
  receivables: { total: string; overdueCount: number; overdueAmount: string; collectedMonth: string } | null;
  stock: { value: string; products: number } | null;
};

const money = (v: unknown) => new Decimal(String(v ?? 0)).toFixed(2);
const ym = (d: Date) => d.toISOString().slice(0, 7);

/** Home page figures, every one computed from the tenant's validated documents (nothing estimated). */
export const getDashboardSpec: ActionSpec<Record<string, never>, Dashboard> = {
  permission: "settings.company.view",
  input: z.object({}).strict(),
  handler: async ({ ctx, tx }) => {
    const today = casablancaToday();
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const seriesStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
    const salesOn = await isModuleEnabled(tx, "sales");
    const has = (p: string) => ctx.permissions.has(p as never);

    let sales: Dashboard["sales"] = null;
    if (salesOn && has("sales.invoices.view")) {
      const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: today }, endDate: { gte: today } }, select: { startDate: true } });
      const yearStart = fy?.startDate ?? new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
      const from = yearStart < seriesStart ? yearStart : seriesStart;
      const rows = await tx.$queryRaw<{ month: Date; ht: Decimal; ytd: Decimal }[]>`
        SELECT date_trunc('month', date)::date AS month,
               sum(CASE WHEN type = 'INVOICE' THEN total_ht ELSE -total_ht END) AS ht,
               sum(CASE WHEN date >= ${yearStart}::date THEN (CASE WHEN type = 'INVOICE' THEN total_ht ELSE -total_ht END) ELSE 0 END) AS ytd
        FROM (
          SELECT date, type::text AS type, total_ht FROM sales_document
          WHERE status = 'VALIDATED' AND type IN ('INVOICE', 'CREDIT_NOTE') AND pos_ticket_id IS NULL
          UNION ALL
          -- Till tickets are sales (an invoice drawn from a ticket is not counted a second time).
          SELECT (sold_at AT TIME ZONE 'Africa/Casablanca')::date, 'INVOICE', total_ht FROM pos_ticket WHERE status = 'VALIDATED'
        ) s
        WHERE date >= ${from}::date AND date <= ${today}::date
        GROUP BY 1`;
      const byKey = new Map(rows.map((r) => [ym(r.month), r]));
      const byMonth = Array.from({ length: 12 }, (_, i) => {
        const m = ym(new Date(Date.UTC(seriesStart.getUTCFullYear(), seriesStart.getUTCMonth() + i, 1)));
        return { month: m, ht: money(byKey.get(m)?.ht) };
      });
      sales = {
        monthHt: money(byKey.get(ym(monthStart))?.ht),
        yearHt: money(rows.reduce((a, r) => a.plus(String(r.ytd)), new Decimal(0))),
        byMonth,
      };
    }

    let receivables: Dashboard["receivables"] = null;
    if (salesOn && has("sales.invoices.view") && has("sales.payments.view")) {
      const [r] = await tx.$queryRaw<{ total: Decimal | null; overdue_count: bigint; overdue_amount: Decimal | null }[]>`
        WITH open AS (
          SELECT d.due_date, d.total_ttc - coalesce(c.s, 0) - coalesce(a.s, 0) AS remaining
          FROM sales_document d
          LEFT JOIN (SELECT source_document_id, sum(total_ttc) s FROM sales_document WHERE type = 'CREDIT_NOTE' AND status = 'VALIDATED' GROUP BY 1) c ON c.source_document_id = d.id
          LEFT JOIN (SELECT pa.invoice_id, sum(pa.amount) s FROM payment_allocation pa JOIN payment p ON p.id = pa.payment_id WHERE p.status = 'VALIDATED' GROUP BY 1) a ON a.invoice_id = d.id
          WHERE d.type = 'INVOICE' AND d.status = 'VALIDATED' AND d.pos_ticket_id IS NULL
        )
        SELECT sum(remaining) FILTER (WHERE remaining > 0) AS total,
               count(*) FILTER (WHERE remaining > 0 AND due_date < ${today}::date) AS overdue_count,
               sum(remaining) FILTER (WHERE remaining > 0 AND due_date < ${today}::date) AS overdue_amount
        FROM open`;
      const collected = await tx.payment.aggregate({ where: { status: "VALIDATED", date: { gte: monthStart, lte: today } }, _sum: { amount: true } });
      receivables = { total: money(r?.total), overdueCount: Number(r?.overdue_count ?? 0), overdueAmount: money(r?.overdue_amount), collectedMonth: money(collected._sum.amount) };
    }

    let stock: Dashboard["stock"] = null;
    if (has("inventory.stock.view") && has("catalog.costs.view") && (await isModuleEnabled(tx, "inventory"))) {
      const s = await tx.stockLevel.aggregate({ _sum: { value: true }, _count: { _all: true }, where: { quantity: { gt: 0 } } });
      stock = { value: money(s._sum.value), products: s._count._all };
    }
    return { sales, receivables, stock };
  },
};
