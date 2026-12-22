import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Plus, Wallet } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listPaymentsSpec, PAYMENT_METHODS } from "@/modules/sales/payments/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ method?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/sales/payments");
  const t = await getTranslations("payments");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const method = PAYMENT_METHODS.find((m) => m === sp.method);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listPaymentsSpec, { method, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/sales/payments?${new URLSearchParams({ ...(method ? { method } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader
        title={t("title")} description={t("description")}
        actions={ctx.permissions.has("sales.payments.create") ? <Link href="/sales/payments/new" className={buttonClass()}><Plus className="h-4 w-4" aria-hidden />{t("new")}</Link> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <Select name="method" defaultValue={method ?? ""} aria-label={t("methodFilter")} className="max-w-56">
          <option value="">{t("allMethods")}</option>
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(`method_${m}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{t("filter")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<Wallet className="h-8 w-8" />} title={t("emptyTitle")} description={method ? t("emptySearch") : t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("number")}</Th><Th>{t("date")}</Th><Th>{t("customer")}</Th><Th>{t("method")}</Th><Th className="text-end">{t("amount")}</Th><Th className="text-end">{t("stamp")}</Th><Th>{tc("status")}</Th></Tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`/sales/payments/${r.id}`} className="font-medium text-accent hover:underline" dir="ltr">{r.number}</Link></Td>
                  <Td className="whitespace-nowrap">{formatDate(r.date, locale, "UTC")}</Td>
                  <Td>{r.customerName}</Td>
                  <Td>{t(`method_${r.method}`)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.amount, locale)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{Number(r.stampAmount) ? formatMoney(r.stampAmount, locale) : "—"}</Td>
                  <Td><Badge tone={r.status === "VALIDATED" ? "success" : "danger"}>{t(`status_${r.status}`)}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{t("total", { count: total })} · {tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      )}
    </>
  );
}
