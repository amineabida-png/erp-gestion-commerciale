import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { LayoutDashboard } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { withTenant } from "@/platform/db/tenant";
import { appDb } from "@/platform/db/client";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getDashboardSpec } from "@/modules/dashboard/specs";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { SalesChart } from "./sales-chart";

function Tile({ label, value, hint, href }: { label: string; value: string; hint?: string; href?: string }) {
  const body = (
    <>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" dir="ltr">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </>
  );
  return <Card className="p-4">{href ? <Link href={href} className="block hover:opacity-80">{body}</Link> : body}</Card>;
}

export default async function DashboardPage() {
  const ctx = await pageContext("/");
  const t = await getTranslations("dashboard");
  const format = await getFormatter();
  const locale = (await getLocale()) as Locale;
  const [user, tenant] = await Promise.all([
    appDb.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } }),
    withTenant(ctx, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } })),
  ]);
  const d = await loadForPage(getDashboardSpec, {}, ctx);
  const m = (v: string) => formatMoney(v, locale);
  const nothing = !d.sales && !d.receivables && !d.stock;
  const quiet = d.sales?.yearHt === "0.00" && (!d.receivables || d.receivables.total === "0.00") && (!d.stock || d.stock.products === 0);
  return (
    <>
      <PageHeader
        title={t("title")}
        description={`${t("welcome", { name: user.name })} — ${tenant.name}`}
        actions={tenant.status === "TRIAL" && tenant.trialEndsAt ? (
          <Badge tone="info">{t("trial", { date: format.dateTime(tenant.trialEndsAt, { dateStyle: "long" }) })}</Badge>
        ) : null}
      />
      {nothing ? <EmptyState icon={<LayoutDashboard className="h-8 w-8" />} title={t("noFigures")} /> : (
        <div className="space-y-6">
          {quiet ? <p className="text-sm text-muted">{t("empty")}</p> : null}
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label={t("keyFigures")}>
            {d.sales ? <Tile label={t("salesMonth")} value={m(d.sales.monthHt)} hint={t("htCreditsDeducted")} href="/sales/invoices" /> : null}
            {d.sales ? <Tile label={t("salesYear")} value={m(d.sales.yearHt)} hint={t("fiscalYear")} /> : null}
            {d.receivables ? <Tile label={t("collectedMonth")} value={m(d.receivables.collectedMonth)} href="/sales/payments" /> : null}
            {d.receivables ? <Tile label={t("receivables")} value={m(d.receivables.total)} hint={d.receivables.overdueCount ? t("overdue", { count: d.receivables.overdueCount, amount: m(d.receivables.overdueAmount) }) : t("noOverdue")} href="/sales/invoices" /> : null}
            {d.stock ? <Tile label={t("stockValue")} value={m(d.stock.value)} hint={t("stockProducts", { count: d.stock.products })} href="/inventory" /> : null}
          </section>
          {d.sales ? (
            <Card>
              <CardHeader title={t("salesByMonth")} description={t("salesByMonthHelp")} />
              <div className="p-5"><SalesChart data={d.sales.byMonth} locale={locale} /></div>
            </Card>
          ) : null}
        </div>
      )}
    </>
  );
}
