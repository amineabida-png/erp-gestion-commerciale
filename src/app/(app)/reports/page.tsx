import { getLocale, getTranslations } from "next-intl/server";
import { BarChart3, Download } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { formatDate, formatMoney, formatNumber } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { GROUPS, getSalesReportSpec, type Group } from "@/modules/reports/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { PrintButton } from "@/components/ui/print-button";
import { buttonClass } from "@/components/ui/button";

const iso = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export default async function SalesReportPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; by?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/reports");
  const t = await getTranslations("reports");
  const locale = (await getLocale()) as Locale;
  const today = casablancaToday().toISOString().slice(0, 10);
  const to = iso(sp.to) ?? today;
  const from = iso(sp.from) ?? `${to.slice(0, 7)}-01`;
  const by: Group = (GROUPS as readonly string[]).includes(sp.by ?? "") ? (sp.by as Group) : "customer";
  const r = await loadForPage(getSalesReportSpec, { from, to, by }, ctx);
  const canExport = ctx.permissions.has("reports.analytics.export");
  const q = (format: string) => new URLSearchParams({ kind: "sales", from, to, by, format }).toString();
  const withCode = by === "customer" || by === "product";
  const label = (x: (typeof r.rows)[number]) => x.label || t(by === "customer" ? "counter" : "none");
  const money = (v: string | null) => (v === null ? "—" : formatMoney(v, locale));
  return (
    <>
      <PageHeader title={t("salesTitle")} description={t("salesHelp")}
        actions={<span className="flex flex-wrap gap-2 print:hidden">
          {canExport ? <><a href={`/reports/export?${q("xlsx")}`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" aria-hidden />{t("exportXlsx")}</a>
            <a href={`/reports/export?${q("csv")}`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" aria-hidden />{t("exportCsv")}</a></> : null}
          <PrintButton label={t("print")} />
        </span>} />
      <form role="search" className="mb-4 flex flex-wrap items-end gap-3 text-sm print:hidden">
        <label className="flex flex-col gap-1">{t("from")}<input type="date" name="from" defaultValue={from} className="rounded-md border border-input bg-surface px-2 py-1" dir="ltr" /></label>
        <label className="flex flex-col gap-1">{t("to")}<input type="date" name="to" defaultValue={to} className="rounded-md border border-input bg-surface px-2 py-1" dir="ltr" /></label>
        <label className="flex flex-col gap-1">{t("groupBy")}
          <select name="by" defaultValue={by} className="rounded-md border border-input bg-surface px-2 py-1">
            {GROUPS.map((g) => <option key={g} value={g}>{t(`by_${g}`)}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonClass("primary", "sm")}>{t("show")}</button>
      </form>
      <p className="mb-3 text-sm text-muted">{t("period", { from: formatDate(new Date(`${from}T00:00:00Z`), locale), to: formatDate(new Date(`${to}T00:00:00Z`), locale) })}{r.showMargin ? ` · ${t("marginHelp")}` : ""}</p>
      {r.noStock ? <p role="note" className="mb-3 rounded-md bg-info-subtle px-3 py-2 text-sm text-info">{t("noStock")}</p> : null}
      {r.uncostedProducts > 0 ? <p role="note" className="mb-3 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">{t("uncosted", { count: r.uncostedProducts })}</p> : null}
      {r.rows.length === 0 ? <EmptyState icon={<BarChart3 className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr>
              <Th>{t(`by_${by}`)}</Th>{withCode ? <Th>{t("code")}</Th> : null}{by === "product" ? <Th className="text-end">{t("quantity")}</Th> : null}
              <Th className="text-end">{t("revenueHt")}</Th>
              {r.showMargin ? <><Th className="text-end">{t("cost")}</Th><Th className="text-end">{t("margin")}</Th><Th className="text-end">{t("marginPercent")}</Th></> : null}
            </Tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <Tr key={x.key}>
                  <Td>{label(x)}</Td>{withCode ? <Td dir="ltr">{x.code ?? "—"}</Td> : null}
                  {by === "product" ? <Td className="text-end tabular-nums" dir="ltr">{x.quantity ? formatNumber(x.quantity, locale, 3) : "—"}</Td> : null}
                  <Td className="text-end tabular-nums" dir="ltr">{money(x.ht)}</Td>
                  {r.showMargin ? <><Td className="text-end tabular-nums" dir="ltr">{money(x.cost)}</Td><Td className="text-end tabular-nums" dir="ltr">{money(x.margin)}</Td><Td className="text-end tabular-nums" dir="ltr">{x.marginPercent ? `${formatNumber(x.marginPercent, locale, 1)} %` : "—"}</Td></> : null}
                </Tr>
              ))}
              <Tr className="font-semibold">
                <Td>{t("total")}</Td>{withCode ? <Td /> : null}{by === "product" ? <Td /> : null}
                <Td className="text-end tabular-nums" dir="ltr">{money(r.total.ht)}</Td>
                {r.showMargin ? <><Td className="text-end tabular-nums" dir="ltr">{money(r.total.cost)}</Td><Td className="text-end tabular-nums" dir="ltr">{money(r.total.margin)}</Td><Td className="text-end tabular-nums" dir="ltr">{r.total.marginPercent ? `${formatNumber(r.total.marginPercent, locale, 1)} %` : "—"}</Td></> : null}
              </Tr>
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
