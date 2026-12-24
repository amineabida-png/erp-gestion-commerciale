import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { BookOpen, Download } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { JOURNALS, listEntriesSpec } from "@/modules/accounting/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { isoOrUndefined, PeriodFilter } from "./period-filter";
import { ReverseEntryButton } from "./entry-actions";

const SOURCE_LINK: Record<string, string> = {
  INVOICE: "/sales/invoices/", CREDIT_NOTE: "/sales/credit-notes/", PAYMENT: "/sales/payments/", PAYMENT_CANCEL: "/sales/payments/",
  PURCHASE_INVOICE: "/purchases/invoices/", PURCHASE_CREDIT_NOTE: "/purchases/credit-notes/", SUPPLIER_PAYMENT: "/purchases/payments/", SUPPLIER_PAYMENT_CANCEL: "/purchases/payments/",
  EXPENSE: "/expenses/", EXPENSE_CANCEL: "/expenses/",
};

export default async function JournalPage({ searchParams }: { searchParams: Promise<{ journal?: string; from?: string; to?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/accounting");
  const t = await getTranslations("accounting");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const journal = JOURNALS.find((j) => j === sp.journal);
  const from = isoOrUndefined(sp.from), to = isoOrUndefined(sp.to);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listEntriesSpec, { journal, from, to, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const canReverse = ctx.permissions.has("accounting.entries.create");
  const q = (extra: Record<string, string>) => new URLSearchParams({ ...(journal ? { journal } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...extra }).toString();
  return (
    <>
      <PageHeader
        title={t("title")} description={t("description")}
        actions={ctx.permissions.has("accounting.entries.export") ? <span className="flex flex-wrap gap-2"><a href={`/accounting/export?${q({})}`} className={buttonClass("secondary")}><Download className="h-4 w-4" aria-hidden />{t("export")}</a><a href={`/accounting/export?${q({ format: "xlsx" })}`} className={buttonClass("secondary")}><Download className="h-4 w-4" aria-hidden />{t("exportXlsx")}</a></span> : null}
      />
      <PeriodFilter journal={journal} journals={JOURNALS} from={from} to={to} />
      {rows.length === 0 ? <EmptyState icon={<BookOpen className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} /> : (
        <div className="space-y-3">
          {rows.map((e) => (
            <Card key={e.id} className="overflow-x-auto">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-2 text-sm">
                <span><span className="font-mono font-medium" dir="ltr">{e.number}</span> · {formatDate(e.date, locale, "UTC")} · {t(`journal_${e.journal}`)}</span>
                <span className="flex flex-wrap items-center gap-2">
                  {SOURCE_LINK[e.sourceType] ? <Link href={`${SOURCE_LINK[e.sourceType]}${e.sourceId}`} className="text-accent hover:underline">{e.label}</Link> : <span>{e.label}</span>}
                  {e.sourceType === "MANUAL" && canReverse ? <ReverseEntryButton id={e.id} number={e.number} /> : null}
                </span>
              </div>
              <Table>
                <thead><Tr><Th className="w-24">{t("account")}</Th><Th>{t("accountLabel")}</Th><Th className="text-end">{t("debit")}</Th><Th className="text-end">{t("credit")}</Th></Tr></thead>
                <tbody>
                  {e.lines.map((l, i) => (
                    <Tr key={i}>
                      <Td className="font-mono" dir="ltr">{l.account}</Td>
                      <Td>{l.accountLabel[locale] ?? l.accountLabel.fr}</Td>
                      <Td className="text-end tabular-nums" dir="ltr">{Number(l.debit) ? formatMoney(l.debit, locale) : ""}</Td>
                      <Td className="text-end tabular-nums" dir="ltr">{Number(l.credit) ? formatMoney(l.credit, locale) : ""}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          ))}
          <div className="flex items-center justify-between p-1 text-sm">
            {page > 1 ? <Link href={`/accounting?${q({ page: String(page - 1) })}`} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{t("total", { count: total })} · {tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={`/accounting?${q({ page: String(page + 1) })}`} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </div>
      )}
    </>
  );
}
