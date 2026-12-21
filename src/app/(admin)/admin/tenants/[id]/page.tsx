import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { getTenantDetail } from "@/platform/admin/tenants";
import { listPlans } from "@/platform/admin/plans";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { TenantStatusBadge } from "../status-badge";
import { TenantActions } from "./tenant-actions";

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await getTenantDetail(id);
  if (!d) notFound();
  const t = await getTranslations("tenants");
  const locale = (await getLocale()) as Locale;
  const plans = await listPlans();
  const name = (n: unknown) => { const m = n as Record<string, string>; return m[locale] ?? m.fr; };
  const p = d.profile;
  const rows: [string, string | null | undefined][] = [
    [t("legalName"), p?.legalName], [t("ice"), p?.ice], [t("ifNumber"), p?.ifNumber], [t("rcNumber"), p?.rcNumber ? `${p.rcNumber}${p.rcCity ? ` (${p.rcCity})` : ""}` : null],
    [t("city"), p?.city], [t("createdAt"), formatDate(d.tenant.createdAt, locale)],
    [t("trialEndsAt"), d.tenant.trialEndsAt ? formatDate(d.tenant.trialEndsAt, locale) : null],
    [t("paidUntil"), d.tenant.paidUntil ? formatDate(d.tenant.paidUntil, locale) : null],
    [t("lastActivity"), d.lastActivityAt ? formatDate(d.lastActivityAt, locale) : null],
  ];
  return (
    <>
      <PageHeader
        title={d.tenant.name}
        description={<TenantStatusBadge status={d.effective.status} reason={d.effective.reason} />}
        actions={
          <TenantActions
            tenantId={d.tenant.id} currentPlan={d.plan.code} isTrial={d.tenant.status === "TRIAL"} isSuspended={d.tenant.status === "SUSPENDED"}
            plans={plans.map((pl) => ({ code: pl.code, label: `${name(pl.name)} — ${formatMoney(pl.priceMonthlyMad.toString(), locale)} HT` }))}
          />
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{t("identity")}</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v ?? "—"}</dd></div>)}
          </dl>
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{t("planAndUsage", { plan: name(d.plan.name) })}</h2>
          <ul className="grid gap-3 text-sm">
            {(["maxUsers", "maxBranches", "maxWarehouses"] as const).map((k) => {
              const u = d.usage[k];
              return (
                <li key={k} className="flex justify-between gap-4">
                  <span>{t(`usage_${k}`)}</span>
                  <span className="tabular-nums">{u.max === null ? t("usageUnlimited", { used: u.used }) : t("usageOf", { used: u.used, max: u.max })}</span>
                </li>
              );
            })}
            <li className="flex justify-between gap-4"><span>{t("activeMembers")}</span><span className="tabular-nums">{d.activeMembers}</span></li>
          </ul>
        </Card>
      </div>
      <Card className="mt-4 overflow-x-auto">
        <h2 className="p-4 pb-0 font-semibold">{t("invoices")}</h2>
        {d.invoices.length === 0 ? <p className="p-4 text-sm text-muted">{t("noInvoices")}</p> : (
          <Table>
            <thead><Tr><Th>{t("invoiceNumber")}</Th><Th>{t("period")}</Th><Th className="text-end">{t("amountTtc")}</Th><Th>{t("invoiceStatus")}</Th></Tr></thead>
            <tbody>
              {d.invoices.map((i) => (
                <Tr key={i.id}>
                  <Td dir="ltr" className="font-mono text-sm">{i.number}</Td>
                  <Td className="text-sm">{formatDate(i.periodStart, locale)} → {formatDate(i.periodEnd, locale)}</Td>
                  <Td className="text-end tabular-nums">{formatMoney(i.amountTtc.toString(), locale)}</Td>
                  <Td className="text-sm">{t(`invoice_${i.status}`)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
