import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getSubscriptionSpec } from "@/modules/billing/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { can } from "@/platform/permissions/can";
import { DeclarePaymentDialog } from "./declare-payment";

const INVOICE_TONE = { ISSUED: "warning", PAID: "success", CANCELLED: "neutral" } as const;
const PAYMENT_TONE = { DECLARED: "info", VALIDATED: "success", REJECTED: "danger" } as const;

export default async function SubscriptionPage() {
  const ctx = await pageContext("/settings/subscription");
  const t = await getTranslations("subscription");
  const locale = (await getLocale()) as Locale;
  const d = await loadForPage(getSubscriptionSpec, {}, ctx);
  const canPay = can(ctx.permissions, "settings.subscription.update") && ctx.tenantStatus !== "SUSPENDED" && !ctx.isSupportSession;
  const planName = (() => { const m = d.plan.name as Record<string, string>; return m[locale] ?? m.fr; })();
  const open = d.invoices.filter((i) => i.kind === "INVOICE" && i.status === "ISSUED");
  const invoiceNumber = new Map(d.invoices.map((i) => [i.id, i.number]));
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-semibold">{t("planTitle", { plan: planName })}</h2>
          <p className="mt-1 text-sm text-muted">{t("priceHt", { price: formatMoney(d.plan.priceMonthlyMad, locale) })}</p>
          <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-2 text-sm">
            {d.trialEndsAt && !d.paidUntil ? <><dt className="text-muted">{t("trialEndsAt")}</dt><dd>{formatDate(d.trialEndsAt, locale)}</dd></> : null}
            {d.paidUntil ? <><dt className="text-muted">{t("paidUntil")}</dt><dd>{formatDate(d.paidUntil, locale)}</dd></> : null}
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
          {d.paymentInstructions?.rib ? (
            <div className="mt-2 space-y-1 text-sm">
              <p>{t("payTo", { name: d.paymentInstructions.legalName })}</p>
              <p>{d.paymentInstructions.bankName} — <span dir="ltr" className="font-mono">{d.paymentInstructions.rib}</span></p>
              <p className="text-muted">{t("payHelp")}</p>
            </div>
          ) : <p className="mt-2 text-sm text-muted">{t("noInstructions")}</p>}
          {canPay && open.length > 0 ? (
            <div className="mt-4"><DeclarePaymentDialog invoices={open.map((i) => ({ id: i.id, label: `${i.number} — ${formatMoney(i.amountTtc, locale)}`, amount: i.amountTtc }))} /></div>
          ) : null}
        </Card>
      </div>

      <Card className="mt-4 overflow-x-auto">
        <CardHeader title={t("invoices")} />
        {d.invoices.length === 0 ? <p className="p-4 text-sm text-muted">{t("noInvoices")}</p> : (
          <Table>
            <thead><Tr><Th>{t("number")}</Th><Th>{t("period")}</Th><Th>{t("dueAt")}</Th><Th className="text-end">{t("amountTtc")}</Th><Th>{t("status")}</Th></Tr></thead>
            <tbody>
              {d.invoices.map((i) => (
                <Tr key={i.id}>
                  <Td><Link href={`/settings/subscription/invoices/${i.id}`} dir="ltr" className="font-mono text-sm text-accent hover:underline">{i.number}</Link></Td>
                  <Td className="text-sm">{formatDate(i.periodStart, locale)} → {formatDate(i.periodEnd, locale)}</Td>
                  <Td className="text-sm">{i.kind === "INVOICE" ? formatDate(i.dueAt, locale) : "—"}</Td>
                  <Td className="text-end tabular-nums">{formatMoney(i.amountTtc, locale)}</Td>
                  <Td><Badge tone={i.kind === "CREDIT_NOTE" ? "neutral" : INVOICE_TONE[i.status as keyof typeof INVOICE_TONE]}>{i.kind === "CREDIT_NOTE" ? t("creditNote") : t(`invoice_${i.status}`)}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card className="mt-4 overflow-x-auto">
        <CardHeader title={t("payments")} />
        {d.payments.length === 0 ? <p className="p-4 text-sm text-muted">{t("noPayments")}</p> : (
          <Table>
            <thead><Tr><Th>{t("paidOn")}</Th><Th>{t("invoice")}</Th><Th>{t("method")}</Th><Th>{t("reference")}</Th><Th className="text-end">{t("amount")}</Th><Th>{t("status")}</Th></Tr></thead>
            <tbody>
              {d.payments.map((p) => (
                <Tr key={p.id}>
                  <Td className="text-sm">{formatDate(p.paidOn, locale)}</Td>
                  <Td dir="ltr" className="font-mono text-sm">{invoiceNumber.get(p.invoiceId) ?? "—"}</Td>
                  <Td className="text-sm">{t(`method_${p.method}`)}</Td>
                  <Td dir="ltr" className="text-sm">{p.reference}</Td>
                  <Td className="text-end tabular-nums">{formatMoney(p.amount, locale)}</Td>
                  <Td>
                    <Badge tone={PAYMENT_TONE[p.status as keyof typeof PAYMENT_TONE]}>{t(`payment_${p.status}`)}</Badge>
                    {p.rejectionReason ? <p className="mt-1 text-xs text-danger">{p.rejectionReason}</p> : null}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
