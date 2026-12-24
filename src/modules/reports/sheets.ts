import type { Cell } from "@/lib/office/xlsx";
import { BUCKETS, type AgingReport, type SalesReport } from "./specs";
import type { PaymentDelaysDeclaration } from "@/modules/payment-terms/declaration";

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

/**
 * Loi 69-21, art. 78-4: detailed statement, one row per late payment or unpaid part, with the columns the text lists
 * (invoice reference, dates, issuer identity, nature, amounts, agreed date, payment, months of delay, fine).
 */
export function paymentDelaysSheet(r: PaymentDelaysDeclaration, t: T, method: (m: string) => string): Cell[][] {
  const head: Cell[] = [
    t("col_reference"), t("col_number"), t("col_issued"), t("col_delivered"), t("col_supplier"), t("col_address"), t("col_rc"), t("col_if"), t("col_ice"),
    t("col_nature"), t("col_ttc"), t("col_due"), t("col_kind"), t("col_date"), t("col_amount"), t("col_method"), t("col_paymentRef"),
    t("col_months"), t("col_rate"), t("col_fine"), t("col_dispute"),
  ];
  const body: Cell[][] = r.rows.flatMap((x) => x.parts.map((p) => [
    x.supplierReference ?? "", x.number ?? "", x.invoiceDate, x.deliveryDate ?? "", x.supplier.name, [x.supplier.address, x.supplier.city].filter(Boolean).join(", "),
    x.supplier.rcNumber ?? "", x.supplier.ifNumber ?? "", x.supplier.ice ?? "", x.nature, Number(x.totalTtc), x.dueDate,
    t(p.kind === "PAID_LATE" ? "kind_paidLate" : "kind_unpaid"), p.date, Number(p.amount), p.method ? method(p.method) : "", p.reference ?? p.paymentNumber ?? "",
    p.months, x.fineApplies ? Number(p.ratePercent) : null, Number(p.fine), x.inDispute ? t("yes") : "",
  ]));
  const totals: Cell[][] = [
    [],
    [t("totalLateTtc"), Number(r.totals.totalTtc)],
    [t("totalUnpaid"), Number(r.totals.unpaid)],
    [t("totalPaidLate"), Number(r.totals.paidLate)],
    [t("totalFine"), Number(r.totals.fine)],
    [t("totalProvisionalFine"), Number(r.totals.provisionalFine)],
    [t("totalDisputed"), Number(r.totals.disputedTtc)],
  ];
  return [head, ...body, ...totals];
}
