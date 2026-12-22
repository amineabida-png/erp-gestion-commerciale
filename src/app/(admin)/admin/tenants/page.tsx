import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { listTenants } from "@/platform/admin/tenants";
import type { Locale } from "@/platform/i18n/config";
import { TenantStatusBadge } from "./status-badge";
import { NewAccountDialog } from "./new-account";
import { Badge } from "@/components/ui/badge";
import { listPlans } from "@/platform/admin/plans";
import { formatDate, formatMoney } from "@/platform/i18n/format";

const STATUSES = ["TRIAL", "ACTIVE", "READ_ONLY", "SUSPENDED"] as const;

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const t = await getTranslations("tenants");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const status = STATUSES.find((s) => s === sp.status);
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, total, pageSize } = await listTenants({ q: sp.q, status, page });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const plans = (await listPlans()).filter((p) => p.active);
  const planName = (n: unknown) => { const m = n as Record<string, string>; return m[locale] ?? m.fr; };
  const href = (p: number) => `/admin/tenants?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader title={t("title")} description={t("description", { count: total })} actions={<NewAccountDialog plans={plans.map((p) => ({ code: p.code, label: `${planName(p.name)} — ${formatMoney(p.priceMad.toString(), locale)} HT` }))} />} />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={sp.q ?? ""} placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")} className="max-w-sm" />
        <Select name="status" defaultValue={status ?? ""} aria-label={t("statusFilter")} className="max-w-48">
          <option value="">{t("allStatuses")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{t("search")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title={t("emptyTitle")} description={t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("company")}</Th><Th>{t("ice")}</Th><Th>{t("plan")}</Th><Th>{t("status")}</Th><Th className="text-end">{t("members")}</Th><Th>{t("createdAt")}</Th></Tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`/admin/tenants/${r.id}`} className="font-medium text-accent hover:underline">{r.name}</Link>{r.city ? <span className="block text-xs text-muted">{r.city}</span> : null}</Td>
                  <Td dir="ltr" className="font-mono text-sm">{r.ice ?? "—"}</Td>
                  <Td dir="ltr" className="font-mono text-sm">{r.planCode}</Td>
                  <Td><TenantStatusBadge status={r.effective.status} reason={r.effective.reason} />{r.alert ? <Badge tone="warning" className="ms-1">{t(`alert_${r.alert}`)}</Badge> : null}</Td>
                  <Td className="text-end tabular-nums">{r.members}</Td>
                  <Td className="text-sm">{formatDate(r.createdAt, locale)}</Td>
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
