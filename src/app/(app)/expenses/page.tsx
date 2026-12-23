import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Plus, ReceiptText } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listExpensesSpec } from "@/modules/expenses/specs";
import { EXPENSE_CATEGORY_KEYS } from "@/modules/expenses/categories";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ category?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/expenses");
  const t = await getTranslations("expenses");
  const tp = await getTranslations("payments");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const category = EXPENSE_CATEGORY_KEYS.find((c) => c === sp.category);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listExpensesSpec, { category, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/expenses?${new URLSearchParams({ ...(category ? { category } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader
        title={t("title")} description={t("description")}
        actions={ctx.permissions.has("expenses.expenses.create") ? <Link href="/expenses/new" className={buttonClass()}><Plus className="h-4 w-4" aria-hidden />{t("new")}</Link> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <Select name="category" defaultValue={category ?? ""} aria-label={t("categoryFilter")} className="max-w-64">
          <option value="">{t("allCategories")}</option>
          {EXPENSE_CATEGORY_KEYS.map((c) => <option key={c} value={c}>{t(`category_${c}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{tp("filter")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<ReceiptText className="h-8 w-8" />} title={t("emptyTitle")} description={category ? tp("emptySearch") : t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{tp("number")}</Th><Th>{tp("date")}</Th><Th>{t("category")}</Th><Th>{t("label")}</Th><Th>{t("payee")}</Th><Th>{tp("method")}</Th><Th className="text-end">{t("totalTtc")}</Th><Th>{tc("status")}</Th></Tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`/expenses/${r.id}`} className="font-medium text-accent hover:underline" dir="ltr">{r.number}</Link></Td>
                  <Td className="whitespace-nowrap">{formatDate(r.date, locale, "UTC")}</Td>
                  <Td>{t(`category_${r.category}`)}</Td>
                  <Td>{r.label}</Td>
                  <Td>{r.payee ?? "—"}</Td>
                  <Td>{tp(`method_${r.method}`)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.totalTtc, locale)}</Td>
                  <Td><Badge tone={r.status === "VALIDATED" ? "success" : "danger"}>{tp(`status_${r.status}`)}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{tp("total", { count: total })} · {tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      )}
    </>
  );
}
