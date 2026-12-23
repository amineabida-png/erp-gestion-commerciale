import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Plus, Wallet } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listSupplierPaymentsSpec } from "@/modules/purchases/payments/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";

export default async function SupplierPaymentsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/purchases/payments");
  const t = await getTranslations("supplierPayments");
  const tp = await getTranslations("payments");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listSupplierPaymentsSpec, { page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/purchases/payments?page=${p}`;
  return (
    <>
      <PageHeader
        title={t("title")} description={t("description")}
        actions={ctx.permissions.has("purchases.payments.create") ? <Link href="/purchases/payments/new" className={buttonClass()}><Plus className="h-4 w-4" aria-hidden />{t("new")}</Link> : null}
      />
      {rows.length === 0 ? (
        <EmptyState icon={<Wallet className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{tp("number")}</Th><Th>{tp("date")}</Th><Th>{t("supplier")}</Th><Th>{tp("method")}</Th><Th className="text-end">{tp("amount")}</Th><Th>{tc("status")}</Th></Tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`/purchases/payments/${r.id}`} className="font-medium text-accent hover:underline" dir="ltr">{r.number}</Link></Td>
                  <Td className="whitespace-nowrap">{formatDate(r.date, locale, "UTC")}</Td>
                  <Td>{r.supplierName}</Td>
                  <Td>{tp(`method_${r.method}`)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.amount, locale)}</Td>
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
