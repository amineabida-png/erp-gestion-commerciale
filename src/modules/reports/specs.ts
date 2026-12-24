import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { can } from "@/platform/permissions/can";
import type { Permission } from "@/platform/permissions/catalog";
import { assertModuleEnabled, isModuleEnabled } from "@/platform/tenancy/modules";

// Reports (wave D). Revenue = validated invoices minus validated credit notes (by their date) plus validated till tickets
// (an invoice drawn from a ticket is not counted twice): the same definition as the dashboard. Margin = revenue minus the
// cost of the stock that left in the period (deliveries and till sales, net of cancellations and returns, valued at the
// weighted average cost recorded on each move): shown only with the right to see costs. Ageing: what remains due on each
// validated invoice today (after credit notes and payments), by days past its due date.

export const GROUPS = ["customer", "product", "category", "rep", "month"] as const;
export type Group = (typeof GROUPS)[number];
export type SalesRow = { key: string; label: string; code: string | null; quantity: string | null; ht: string; cost: string | null; margin: string | null; marginPercent: string | null };
export type SalesReport = { from: string; to: string; by: Group; rows: SalesRow[]; total: { ht: string; cost: string | null; margin: string | null; marginPercent: string | null }; showMargin: boolean;
  /** Stocked products invoiced over the period beyond what left the stock (invoice without delivery note, or delivered
   *  in another period): their cost is missing, so the margin is overstated. */
  uncostedProducts: number;
  /** Company without stock management: no cost is tracked, so no margin is shown. */
  noStock: boolean };

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.date_format" }).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), { message: "errors.date_format" });
export const salesInput = z.object({ from: day, to: day, by: z.enum(GROUPS) }).superRefine((v, c) => {
  if (v.from > v.to) c.addIssue({ code: "custom", path: ["to"], message: "errors.period_order" });
  else if (Date.parse(v.to) - Date.parse(v.from) > 3 * 366 * 86_400_000) c.addIssue({ code: "custom", path: ["to"], message: "errors.period_too_long" });
});

const money = (v: Decimal.Value | null | undefined) => new Decimal(v ? String(v) : 0).toFixed(2);
const pct = (margin: Decimal, ht: Decimal) => (ht.isZero() ? null : margin.div(ht).times(100).toFixed(1));

type Raw = { key: string | null; label: string | null; code: string | null; quantity: Decimal | null; ht: Decimal | null; cost: Decimal | null };

async function salesRows(tx: Tx, from: Date, to: Date, by: Group): Promise<Raw[]> {
  // One row per revenue line (HT after line discount) and per cost line, then grouped by the chosen key.
  const keyExpr = {
    customer: { key: "customer_id::text", label: "customer_name", code: "customer_code" },
    product: { key: "product_id::text", label: "product_name", code: "product_code" },
    category: { key: "category_id::text", label: "category_name", code: "NULL" },
    rep: { key: "rep_id::text", label: "rep_name", code: "NULL" },
    month: { key: "to_char(date, 'YYYY-MM')", label: "to_char(date, 'YYYY-MM')", code: "NULL" },
  }[by];
  // keyExpr comes from a fixed table above (never from the request): safe to place in the statement.
  return tx.$queryRawUnsafe<Raw[]>(`
    WITH facts AS (
      SELECT d.date, d.customer_id, cu.name AS customer_name, cu.code AS customer_code,
             coalesce(d.sales_rep_id, cu.sales_rep_id) AS rep_id,
             l.product_id, p.name AS product_name, p.reference AS product_code, p.category_id, pc.name AS category_name,
             CASE WHEN d.type = 'INVOICE' THEN l.quantity ELSE -l.quantity END AS quantity,
             CASE WHEN d.type = 'INVOICE' THEN l.line_ht ELSE -l.line_ht END AS ht, 0::numeric AS cost
      FROM sales_document d
      JOIN sales_document_line l ON l.document_id = d.id
      JOIN customer cu ON cu.id = d.customer_id
      LEFT JOIN product p ON p.id = l.product_id
      LEFT JOIN product_category pc ON pc.id = p.category_id
      WHERE d.status = 'VALIDATED' AND d.type IN ('INVOICE', 'CREDIT_NOTE') AND d.pos_ticket_id IS NULL
        AND d.date BETWEEN $1::date AND $2::date
      UNION ALL
      SELECT (t.sold_at AT TIME ZONE 'Africa/Casablanca')::date, NULL, NULL, NULL, NULL,
             l.product_id, p.name, p.reference, p.category_id, pc.name, l.quantity, l.line_ht, 0
      FROM pos_ticket t
      JOIN pos_ticket_line l ON l.ticket_id = t.id
      JOIN product p ON p.id = l.product_id
      LEFT JOIN product_category pc ON pc.id = p.category_id
      WHERE t.status = 'VALIDATED' AND (t.sold_at AT TIME ZONE 'Africa/Casablanca')::date BETWEEN $1::date AND $2::date
      UNION ALL
      SELECT m.date, coalesce(sd.customer_id, NULL), cu.name, cu.code, coalesce(sd.sales_rep_id, cu.sales_rep_id),
             m.product_id, p.name, p.reference, p.category_id, pc.name, 0,
             0, CASE WHEN m.kind IN ('DELIVERY_OUT', 'POS_SALE') THEN m.value ELSE -m.value END
      FROM stock_move m
      JOIN product p ON p.id = m.product_id
      LEFT JOIN product_category pc ON pc.id = p.category_id
      LEFT JOIN sales_document sd ON sd.id = m.sales_document_id
      LEFT JOIN customer cu ON cu.id = sd.customer_id
      WHERE m.kind IN ('DELIVERY_OUT', 'DELIVERY_CANCEL', 'RETURN_IN', 'POS_SALE', 'POS_CANCEL')
        AND m.date BETWEEN $1::date AND $2::date
    )
    SELECT ${keyExpr.key} AS key, max(${keyExpr.label}) AS label, max(${keyExpr.code}) AS code,
           sum(f.quantity) AS quantity, sum(f.ht) AS ht, sum(f.cost) AS cost
    FROM (SELECT facts.*, rm.name AS rep_name FROM facts
          LEFT JOIN membership ms ON ms.id = facts.rep_id
          LEFT JOIN "user" rm ON rm.id = ms.user_id) f
    GROUP BY 1
    ORDER BY sum(f.ht) DESC NULLS LAST, 1`, from, to);
}

async function uncostedProducts(tx: Tx, from: Date, to: Date): Promise<number> {
  const r = await tx.$queryRaw<{ n: number }[]>`
    WITH invoiced AS (
      SELECT l.product_id, sum(CASE WHEN d.type = 'INVOICE' THEN l.quantity ELSE -l.quantity END) AS q
      FROM sales_document d JOIN sales_document_line l ON l.document_id = d.id JOIN product p ON p.id = l.product_id
      WHERE d.status = 'VALIDATED' AND d.type IN ('INVOICE', 'CREDIT_NOTE') AND d.pos_ticket_id IS NULL AND p.kind = 'STOCK'
        AND d.date BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1),
    delivered AS (
      SELECT m.product_id, sum(CASE WHEN m.kind = 'DELIVERY_OUT' THEN m.quantity ELSE -m.quantity END) AS q
      FROM stock_move m
      WHERE m.kind IN ('DELIVERY_OUT', 'DELIVERY_CANCEL', 'RETURN_IN') AND m.date BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1)
    SELECT count(*)::int AS n FROM invoiced i LEFT JOIN delivered d ON d.product_id = i.product_id
    WHERE i.q > coalesce(d.q, 0)`;
  return r[0].n;
}

export const getSalesReportSpec: ActionSpec<z.output<typeof salesInput>, SalesReport> = {
  permission: "reports.analytics.view", module: "sales", input: salesInput as unknown as z.ZodType<z.output<typeof salesInput>>,
  async handler({ ctx, input, tx }) {
    if (!can(ctx.permissions, "sales.invoices.view")) throw new ActionError("FORBIDDEN", "errors.forbidden");
    const noStock = !(await isModuleEnabled(tx, "inventory"));
    const showMargin = !noStock && can(ctx.permissions, "catalog.costs.view");
    const raw = await salesRows(tx, new Date(`${input.from}T00:00:00Z`), new Date(`${input.to}T00:00:00Z`), input.by);
    let tHt = new Decimal(0), tCost = new Decimal(0);
    const rows = raw.map((r) => {
      const ht = new Decimal(String(r.ht ?? 0)), cost = new Decimal(String(r.cost ?? 0));
      tHt = tHt.plus(ht); tCost = tCost.plus(cost);
      const margin = ht.minus(cost);
      return {
        key: r.key ?? "none", label: r.label ?? "", code: r.code,
        quantity: input.by === "product" && r.quantity !== null ? new Decimal(String(r.quantity)).toFixed(3) : null,
        ht: money(ht), cost: showMargin ? money(cost) : null, margin: showMargin ? money(margin) : null,
        marginPercent: showMargin ? pct(margin, ht) : null,
      };
    }).filter((r) => r.ht !== "0.00" || (showMargin && r.cost !== "0.00"));
    const tMargin = tHt.minus(tCost);
    return {
      from: input.from, to: input.to, by: input.by, rows, showMargin, noStock,
      uncostedProducts: showMargin ? await uncostedProducts(tx, new Date(`${input.from}T00:00:00Z`), new Date(`${input.to}T00:00:00Z`)) : 0,
      total: { ht: money(tHt), cost: showMargin ? money(tCost) : null, margin: showMargin ? money(tMargin) : null, marginPercent: showMargin ? pct(tMargin, tHt) : null },
    };
  },
};

// ── Ancienneté des créances et des dettes ──
export const BUCKETS = ["notDue", "d1_30", "d31_60", "d61_90", "d90plus"] as const;
export type Bucket = (typeof BUCKETS)[number];
export type AgingRow = { partyId: string; code: string | null; name: string; invoices: number; total: string } & Record<Bucket, string>;
export type AgingReport = { side: "receivables" | "payables"; asOf: string; rows: AgingRow[]; total: Record<Bucket | "total", string> };

const agingInput = z.object({ side: z.enum(["receivables", "payables"]) });
const SIDE_PERMS: Record<"receivables" | "payables", Permission[]> = {
  receivables: ["sales.invoices.view", "sales.payments.view"],
  payables: ["purchases.invoices.view", "purchases.payments.view"],
};

export async function agingRows(tx: Tx, side: "receivables" | "payables", today: Date) {
  const sql = side === "receivables" ? `
    SELECT d.id, d.customer_id AS party_id, cu.code, cu.name, coalesce(d.due_date, d.date) AS due,
           d.total_ttc - coalesce(c.s, 0) - coalesce(a.s, 0) AS remaining
    FROM sales_document d
    JOIN customer cu ON cu.id = d.customer_id
    LEFT JOIN (SELECT source_document_id, sum(total_ttc) s FROM sales_document WHERE type = 'CREDIT_NOTE' AND status = 'VALIDATED' GROUP BY 1) c ON c.source_document_id = d.id
    LEFT JOIN (SELECT pa.invoice_id, sum(pa.amount) s FROM payment_allocation pa JOIN payment p ON p.id = pa.payment_id WHERE p.status = 'VALIDATED' GROUP BY 1) a ON a.invoice_id = d.id
    WHERE d.type = 'INVOICE' AND d.status = 'VALIDATED' AND d.pos_ticket_id IS NULL` : `
    SELECT d.id, d.supplier_id AS party_id, s.code, s.name, coalesce(d.due_date, d.date) AS due,
           d.total_ttc - coalesce(c.s, 0) - coalesce(a.s, 0) AS remaining
    FROM purchase_document d
    JOIN supplier s ON s.id = d.supplier_id
    LEFT JOIN (SELECT source_document_id, sum(total_ttc) s FROM purchase_document WHERE type = 'CREDIT_NOTE' AND status = 'VALIDATED' GROUP BY 1) c ON c.source_document_id = d.id
    LEFT JOIN (SELECT pa.invoice_id, sum(pa.amount) s FROM supplier_payment_allocation pa JOIN supplier_payment p ON p.id = pa.payment_id WHERE p.status = 'VALIDATED' GROUP BY 1) a ON a.invoice_id = d.id
    WHERE d.type = 'INVOICE' AND d.status = 'VALIDATED'`;
  const open = await tx.$queryRawUnsafe<{ id: string; party_id: string; code: string | null; name: string; due: Date; remaining: Decimal }[]>(
    `SELECT * FROM (${sql}) x WHERE remaining > 0 ORDER BY name, due`);
  return open.map((o) => {
    const late = Math.floor((today.getTime() - o.due.getTime()) / 86_400_000);
    const bucket: Bucket = late <= 0 ? "notDue" : late <= 30 ? "d1_30" : late <= 60 ? "d31_60" : late <= 90 ? "d61_90" : "d90plus";
    return { ...o, remaining: new Decimal(String(o.remaining)), late, bucket };
  });
}

export const getAgingReportSpec: ActionSpec<z.output<typeof agingInput>, AgingReport> = {
  permission: "reports.analytics.view", input: agingInput,
  async handler({ ctx, input, tx }) {
    if (!SIDE_PERMS[input.side].every((p) => can(ctx.permissions, p))) throw new ActionError("FORBIDDEN", "errors.forbidden");
    await assertModuleEnabled(tx, input.side === "receivables" ? "sales" : "purchases");
    const today = casablancaToday();
    const open = await agingRows(tx, input.side, today);
    const by = new Map<string, { code: string | null; name: string; invoices: number; sums: Record<Bucket, Decimal> }>();
    const zero = () => Object.fromEntries(BUCKETS.map((b) => [b, new Decimal(0)])) as Record<Bucket, Decimal>;
    const tot = zero();
    for (const o of open) {
      const row = by.get(o.party_id) ?? { code: o.code, name: o.name, invoices: 0, sums: zero() };
      row.invoices++;
      row.sums[o.bucket] = row.sums[o.bucket].plus(o.remaining);
      tot[o.bucket] = tot[o.bucket].plus(o.remaining);
      by.set(o.party_id, row);
    }
    const sum = (s: Record<Bucket, Decimal>) => BUCKETS.reduce((a, b) => a.plus(s[b]), new Decimal(0));
    const rows = [...by.entries()].map(([partyId, r]) => ({
      partyId, code: r.code, name: r.name, invoices: r.invoices, total: money(sum(r.sums)),
      ...(Object.fromEntries(BUCKETS.map((b) => [b, money(r.sums[b])])) as Record<Bucket, string>),
    })).sort((a, b) => Number(b.total) - Number(a.total) || a.name.localeCompare(b.name));
    return {
      side: input.side, asOf: today.toISOString().slice(0, 10), rows,
      total: { ...(Object.fromEntries(BUCKETS.map((b) => [b, money(tot[b])])) as Record<Bucket, string>), total: money(sum(tot)) },
    };
  },
};
