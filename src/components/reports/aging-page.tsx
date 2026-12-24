import { getLocale, getTranslations } from "next-intl/server";
import { Download, Hourglass } from "lucide-react";
import type { RequestContext } from "@/platform/auth/context";
import { loadForPage } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { BUCKETS, getAgingReportSpec } from "@/modules/reports/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { PrintButton } from "@/components/ui/print-button";
import { buttonClass } from "@/components/ui/button";

/** Ageing of what customers owe or what is owed to suppliers, by days past due. */
export async function AgingPage({ ctx, side }: { ctx: RequestContext; side: "receivables" | "payables" }) {
  const t = await getTranslations("reports");
  const locale = (await getLocale()) as Locale;
  const r = await loadForPage(getAgingReportSpec, { side }, ctx);
  const canExport = ctx.permissions.has("reports.analytics.export");
  const partyHref = (id: string) => (side === "receivables" ? `/customers/${id}` : `/purchases/suppliers/${id}`);
  return (
    <>
      <PageHeader title={t(`${side}Title`)} description={t(`${side}Help`, { date: formatDate(new Date(`${r.asOf}T00:00:00Z`), locale) })}
        actions={<span className="flex flex-wrap gap-2 print:hidden">
          {canExport ? <><a href={`/reports/export?kind=${side}&format=xlsx`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" aria-hidden />{t("exportXlsx")}</a>
            <a href={`/reports/export?kind=${side}&format=csv`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" aria-hidden />{t("exportCsv")}</a></> : null}
          <PrintButton label={t("print")} />
        </span>} />
      {r.rows.length === 0 ? <EmptyState icon={<Hourglass className="h-8 w-8" />} title={t(`${side}Empty`)} description={t("agingEmptyText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr>
              <Th>{t(side === "receivables" ? "customer" : "supplier")}</Th><Th className="text-end">{t("invoices")}</Th>
              {BUCKETS.map((b) => <Th key={b} className="text-end">{t(`bucket_${b}`)}</Th>)}<Th className="text-end">{t("total")}</Th>
            </Tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <Tr key={x.partyId}>
                  <Td><a href={partyHref(x.partyId)} className="text-accent hover:underline">{x.name}</a>{x.code ? <span className="ms-2 text-xs text-muted" dir="ltr">{x.code}</span> : null}</Td>
                  <Td className="text-end tabular-nums">{x.invoices}</Td>
                  {BUCKETS.map((b) => <Td key={b} className={`text-end tabular-nums ${b !== "notDue" && Number(x[b]) > 0 ? "text-danger" : ""}`} dir="ltr">{Number(x[b]) ? formatMoney(x[b], locale) : "—"}</Td>)}
                  <Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(x.total, locale)}</Td>
                </Tr>
              ))}
              <Tr className="font-semibold">
                <Td>{t("total")}</Td><Td />
                {BUCKETS.map((b) => <Td key={b} className="text-end tabular-nums" dir="ltr">{formatMoney(r.total[b], locale)}</Td>)}
                <Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.total.total, locale)}</Td>
              </Tr>
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
