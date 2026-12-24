import { NextResponse, type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { can } from "@/platform/permissions/can";
import { getAgingReportSpec, getSalesReportSpec } from "@/modules/reports/specs";
import { agingSheet, paymentDelaysSheet, salesSheet } from "@/modules/reports/sheets";
import { getPaymentDelaysDeclarationSpec } from "@/modules/payment-terms/declaration";
import { buildCsv } from "@/lib/office/csv";
import { buildXlsx, type Cell } from "@/lib/office/xlsx";
import { fileResponse } from "@/lib/office/response";

/** Excel or CSV export of a report, with the same figures and the same rights as the screen. */
export async function GET(req: NextRequest) {
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  if (!can(ctx.permissions, "reports.analytics.export")) return new NextResponse(null, { status: 404 });
  const p = req.nextUrl.searchParams;
  const t = await getTranslations("reports");
  const kind = p.get("kind");
  let rows: Cell[][], name: string;
  if (kind === "delays") {
    const res = await runAction(getPaymentDelaysDeclarationSpec, ctx, { year: p.get("year") ?? "", quarter: p.get("quarter") ?? "" });
    if (!res.ok) return new NextResponse(null, { status: res.error.code === "VALIDATION" ? 400 : 404 });
    const tl = await getTranslations("paymentLaw");
    const tp = await getTranslations("payments");
    rows = paymentDelaysSheet(res.data, tl, (m) => (tp.has(`method_${m}`) ? tp(`method_${m}`) : m));
    name = `${tl("file")}-${res.data.year}-T${res.data.quarter}`;
  } else if (kind === "receivables" || kind === "payables") {
    const res = await runAction(getAgingReportSpec, ctx, { side: kind });
    if (!res.ok) return new NextResponse(null, { status: 404 });
    rows = agingSheet(res.data, t);
    name = `${t(kind === "receivables" ? "fileReceivables" : "filePayables")}-${res.data.asOf}`;
  } else {
    const res = await runAction(getSalesReportSpec, ctx, { from: p.get("from") ?? "", to: p.get("to") ?? "", by: p.get("by") ?? "customer" });
    if (!res.ok) return new NextResponse(null, { status: res.error.code === "VALIDATION" ? 400 : 404 });
    rows = salesSheet(res.data, t);
    name = `${t("fileSales")}-${res.data.from}-${res.data.to}`;
  }
  if (p.get("format") === "csv") {
    return fileResponse(buildCsv(rows.map((r) => r.map((c) => (typeof c === "number" ? String(c).replace(".", ",") : c)))), `${name}.csv`);
  }
  return fileResponse(buildXlsx([{ name: t("title"), rows, widths: [34, 14, 12, 14, 14, 14, 12, 14] }]), `${name}.xlsx`);
}
