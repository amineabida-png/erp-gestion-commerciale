import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { listVouchers } from "@/platform/admin/vouchers";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { VoucherBadge } from "./voucher-badge";
import { VoucherActions } from "./voucher-actions";

const STATUSES = ["PENDING", "PAID", "CANCELLED"] as const;

export default async function VouchersPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const t = await getTranslations("vouchers");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const status = STATUSES.find((s) => s === sp.status);
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, total, pageSize } = await listVouchers({ status, page });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/admin/vouchers?${new URLSearchParams({ ...(status ? { status } : {}), page: String(p) })}`;
  const name = (n: unknown) => { const m = n as Record<string, string>; return m[locale] ?? m.fr; };
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <form className="mb-4 flex flex-wrap gap-2">
        <Select name="status" defaultValue={status ?? ""} aria-label={t("statusFilter")} className="max-w-56">
          <option value="">{t("allStatuses")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{t("filter")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title={t("emptyTitle")} description={t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("number")}</Th><Th>{t("client")}</Th><Th>{t("plan")}</Th><Th className="text-end">{t("amount")}</Th><Th>{t("status")}</Th><Th>{t("date")}</Th><Th><span className="sr-only">{t("actions")}</span></Th></Tr></thead>
            <tbody>
              {rows.map((v) => (
                <Tr key={v.id}>
                  <Td dir="ltr" className="font-mono text-sm">{v.number}</Td>
                  <Td><Link href={`/admin/tenants/${v.tenantId}`} className="text-accent hover:underline">{v.clientName}</Link></Td>
                  <Td className="text-sm">{name(v.planName)}</Td>
                  <Td className="text-end tabular-nums">{formatMoney(v.amountMad.toFixed(2), locale)}</Td>
                  <Td><VoucherBadge status={v.status} /></Td>
                  <Td className="text-sm">{formatDate(v.paidAt ?? v.createdAt, locale)}</Td>
                  <Td><VoucherActions voucherId={v.id} number={v.number} pending={v.status === "PENDING"} /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      )}
    </>
  );
}
