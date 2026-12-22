import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getSubscriptionSpec } from "@/modules/subscription/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";

const VOUCHER_TONE = { PENDING: "warning", PAID: "success", CANCELLED: "neutral" } as const;

export default async function SubscriptionPage() {
  const ctx = await pageContext("/settings/subscription");
  const t = await getTranslations("subscription");
  const locale = (await getLocale()) as Locale;
  const d = await loadForPage(getSubscriptionSpec, {}, ctx);
  const name = (n: unknown) => { const m = n as Record<string, string>; return m[locale] ?? m.fr; };
  const pending = d.vouchers.filter((v) => v.status === "PENDING");
  const lifetime = d.plan.period === "LIFETIME" && d.status === "ACTIVE";
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-semibold">{t("planTitle", { plan: name(d.plan.name) })}</h2>
          <p className="mt-1 text-sm text-muted">{t(`price_${d.plan.period}`, { price: formatMoney(d.plan.priceMad, locale) })}</p>
          <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-2 text-sm">
            {d.status === "TRIAL" && d.trialEndsAt ? <><dt className="text-muted">{t("trialEndsAt")}</dt><dd>{formatDate(d.trialEndsAt, locale)}</dd></> : null}
            {lifetime ? <><dt className="text-muted">{t("paidUntil")}</dt><dd>{t("lifetime")}</dd></> : null}
            {!lifetime && d.paidUntil ? <><dt className="text-muted">{t("paidUntil")}</dt><dd>{formatDate(d.paidUntil, locale)}</dd></> : null}
            {(["maxUsers", "maxBranches", "maxWarehouses"] as const).map((k) => (
              <div key={k} className="contents">
                <dt className="text-muted">{t(`usage_${k}`)}</dt>
                <dd className="tabular-nums">{d.usage[k].max === null ? t("usageUnlimited", { used: d.usage[k].used }) : t("usageOf", { used: d.usage[k].used, max: d.usage[k].max })}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">{t("howToPay")}</h2>
          <p className="mt-2 text-sm">{t("payHelp")}</p>
          {d.contact?.paymentInstructions ? <p className="mt-3 whitespace-pre-line text-sm">{d.contact.paymentInstructions}</p> : <p className="mt-3 text-sm text-muted">{t("noInstructions")}</p>}
          {d.contact?.phone || d.contact?.email ? <p className="mt-3 text-sm text-muted" dir="ltr">{[d.contact.phone, d.contact.email].filter(Boolean).join(" · ")}</p> : null}
          {pending.length > 0 ? <p className="mt-3 text-sm font-medium">{t("pendingCount", { count: pending.length })}</p> : null}
        </Card>
      </div>

      <Card className="mt-4 overflow-x-auto">
        <CardHeader title={t("vouchers")} description={t("vouchersHelp")} />
        {d.vouchers.length === 0 ? <p className="p-4 text-sm text-muted">{t("noVouchers")}</p> : (
          <Table>
            <thead><Tr><Th>{t("number")}</Th><Th>{t("reason")}</Th><Th>{t("plan")}</Th><Th className="text-end">{t("amount")}</Th><Th>{t("status")}</Th><Th>{t("date")}</Th></Tr></thead>
            <tbody>
              {d.vouchers.map((v) => (
                <Tr key={v.id}>
                  <Td dir="ltr" className="font-mono text-sm">{v.number}</Td>
                  <Td className="text-sm">{v.reason}</Td>
                  <Td className="text-sm">{name(v.planName)}</Td>
                  <Td className="text-end tabular-nums">{formatMoney(v.amountMad, locale)} {t("ht")}</Td>
                  <Td><Badge tone={VOUCHER_TONE[v.status]}>{t(`voucher_${v.status}`)}</Badge></Td>
                  <Td className="text-sm">{formatDate(v.paidAt ?? v.createdAt, locale)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
