import type { Cell } from "@/lib/office/xlsx";
import { BUCKETS, type AgingReport, type SalesReport } from "./specs";

type T = (key: string, values?: Record<string, string | number>) => string;
const n = (v: string | null) => (v === null ? null : Number(v));

/** Rows of the sales report as shown on screen (header first), for Excel and CSV. */
export function salesSheet(r: SalesReport, t: T): Cell[][] {
  const head: Cell[] = [t(`by_${r.by}`)];
  if (r.by === "customer" || r.by === "product") head.push(t("code"));
  if (r.by === "product") head.push(t("quantity"));
  head.push(t("revenueHt"));
  if (r.showMargin) head.push(t("cost"), t("margin"), t("marginPercent"));
  const label = (x: SalesReport["rows"][number]) => x.label || t(r.by === "customer" ? "counter" : "none");
  const body = r.rows.map((x) => {
    const row: Cell[] = [label(x)];
    if (r.by === "customer" || r.by === "product") row.push(x.code ?? "");
    if (r.by === "product") row.push(n(x.quantity));
    row.push(n(x.ht));
    if (r.showMargin) row.push(n(x.cost), n(x.margin), n(x.marginPercent));
    return row;
  });
  const total: Cell[] = [t("total")];
  if (r.by === "customer" || r.by === "product") total.push("");
  if (r.by === "product") total.push("");
  total.push(n(r.total.ht));
  if (r.showMargin) total.push(n(r.total.cost), n(r.total.margin), n(r.total.marginPercent));
  return [head, ...body, total];
}

export function agingSheet(r: AgingReport, t: T): Cell[][] {
  return [
    [t(r.side === "receivables" ? "customer" : "supplier"), t("code"), t("invoices"), ...BUCKETS.map((b) => t(`bucket_${b}`)), t("total")],
    ...r.rows.map((x) => [x.name, x.code ?? "", x.invoices, ...BUCKETS.map((b) => Number(x[b])), Number(x.total)]),
    [t("total"), "", null, ...BUCKETS.map((b) => Number(r.total[b])), Number(r.total.total)],
  ];
}
