import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { getPlatformStats } from "@/platform/admin/stats";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { ADMIN_NAV } from "./nav";
import { SignupsChart } from "./signups-chart";

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </Card>
  );
}

export default async function AdminHome() {
  await requirePlatformAdmin();
  const t = await getTranslations("admin");
  const ts = await getTranslations("adminStats");
  const locale = (await getLocale()) as Locale;
  const s = await getPlatformStats(new Date());
  const money = (d: { toFixed(n: number): string }) => formatMoney(d.toFixed(2), locale);
  const items = ADMIN_NAV.map((n) => ({ href: n.href, icon: n.icon, title: t(n.key), text: t(`${n.key}Description`) }));
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <section aria-labelledby="stats-title" className="mb-6">
        <h2 id="stats-title" className="sr-only">{ts("title")}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label={ts("mrr")} value={money(s.mrrHt)} hint={ts("mrrHint")} />
          <Tile label={ts("collected")} value={money(s.collectedThisMonth)} hint={ts("collectedHint")} />
          <Tile label={ts("pending")} value={money(s.pendingVouchers)} hint={ts("pendingHint")} />
          <Tile label={ts("lifetime")} value={s.lifetime.max === null ? String(s.lifetime.sold) : `${s.lifetime.sold} / ${s.lifetime.max}`} hint={ts("lifetimeHint")} />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader title={ts("tenants")} />
            <dl className="grid grid-cols-[1fr_auto] gap-y-2 p-5 text-sm">
              {(["TRIAL", "ACTIVE", "READ_ONLY", "SUSPENDED"] as const).map((k) => (
                <div key={k} className="contents"><dt className="text-muted">{ts(`status_${k}`)}</dt><dd className="text-end font-medium tabular-nums">{s.tenantsByStatus[k]}</dd></div>
              ))}
              <dt className="border-t border-border pt-2 text-muted">{ts("activeUsers")}</dt>
              <dd className="border-t border-border pt-2 text-end font-medium tabular-nums">{s.activeUsers30d}</dd>
            </dl>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader title={ts("signups")} description={ts("signupsHint")} />
            <div className="p-5"><SignupsChart data={s.signupsByMonth} locale={locale} /></div>
          </Card>
        </div>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((i) => (
          <Link key={i.href} href={i.href}>
            <Card className="flex gap-4 p-5 transition-colors hover:border-accent">
              <i.icon className="h-6 w-6 text-accent" aria-hidden />
              <div><p className="font-semibold">{i.title}</p><p className="mt-1 text-sm text-muted">{i.text}</p></div>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
