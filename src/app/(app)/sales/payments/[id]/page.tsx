import Link from "next/link";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getPaymentSpec } from "@/modules/sales/payments/specs";
import { getCompanyProfileSpec } from "@/modules/settings/company/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { PrintButton } from "@/components/ui/print-button";
import { CancelPayment } from "./cancel-payment";
import { PdfLinks } from "@/components/ui/pdf-links";

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/sales/payments/${id}`);
  const t = await getTranslations("payments");
  const locale = (await getLocale()) as Locale;
  const p = await loadForPage(getPaymentSpec, { id }, ctx);
  const company = await loadForPage(getCompanyProfileSpec, {}, ctx).catch(() => null);
  const canCancel = p.status === "VALIDATED" && ctx.permissions.has("sales.payments.cancel");
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={`${t("receipt")} ${p.number}`}
          actions={<div className="flex flex-wrap items-center gap-2"><PdfLinks href={`/print/payments/${p.id}`} /><PrintButton label={t("print")} />{canCancel ? <CancelPayment id={p.id} number={p.number} /> : null}</div>}
        />
        <p className="mb-4 flex flex-wrap gap-3 text-sm">
          <Badge tone={p.status === "VALIDATED" ? "success" : "danger"}>{t(`status_${p.status}`)}</Badge>
          <Link href="/sales/payments" className="text-accent hover:underline">{t("backToList")}</Link>
          {p.cashSession ? <Link href={`/cash/sessions/${p.cashSession.id}`} className="text-accent hover:underline">{t("openSession", { code: p.cashSession.registerCode })}</Link> : null}
        </p>
        {p.status === "CANCELLED" ? (
          <p className="mb-4 flex items-start gap-2 rounded-md border border-danger/40 bg-danger-subtle p-3 text-sm text-danger" role="note">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{t("cancelledOn", { date: p.cancelledAt ? formatDate(p.cancelledAt, locale) : "", reason: p.cancelReason ?? "" })}
          </p>
        ) : null}
      </div>
      <Card>
        <CardBody>
          <article className="space-y-5">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="font-semibold">{company?.legalName}</p>
                {company?.ice ? <p className="text-sm text-muted" dir="ltr">ICE {company.ice}</p> : null}
                {company?.address || company?.city ? <p className="text-sm text-muted">{[company.address, company.city].filter(Boolean).join(", ")}</p> : null}
              </div>
              <div className="text-end">
                <h2 className="text-lg font-bold">{t("receipt").toUpperCase()}</h2>
                <p className="font-mono text-sm" dir="ltr">{p.number}</p>
                <p className="text-sm text-muted">{formatDate(p.date, locale, "UTC")}</p>
              </div>
            </header>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">{t("receivedFrom")}</dt><dd className="font-medium">{p.customer.name}{p.customer.ice ? <span className="block text-muted" dir="ltr">ICE {p.customer.ice}</span> : null}</dd></div>
              <div><dt className="text-muted">{t("method")}</dt><dd>{t(`method_${p.method}`)}{p.reference ? <span dir="ltr"> · {p.reference}</span> : null}{p.bankName ? ` · ${p.bankName}` : ""}{p.dueDate ? ` · ${t("dueOn", { date: formatDate(p.dueDate, locale, "UTC") })}` : ""}</dd></div>
            </dl>
            <Table>
              <thead><Tr><Th>{t("invoice")}</Th><Th className="text-end">{t("amountApplied")}</Th></Tr></thead>
              <tbody>
                {p.allocations.map((a) => (
                  <Tr key={a.invoiceId}>
                    <Td><Link href={`/sales/invoices/${a.invoiceId}`} className="text-accent hover:underline print:text-foreground" dir="ltr">{a.invoiceNumber}</Link></Td>
                    <Td className="text-end tabular-nums" dir="ltr">{formatMoney(a.amount, locale)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <dl className="ms-auto grid max-w-sm grid-cols-2 gap-x-6 gap-y-1 text-sm tabular-nums">
              <dt className="text-muted">{t("amount")}</dt><dd className="text-end" dir="ltr">{formatMoney(p.amount, locale)}</dd>
              {p.method === "ESPECES" ? (
                <>
                  <dt className="text-muted">{p.stampRate ? t("stampAt", { rate: Number(p.stampRate).toLocaleString(locale) }) : t("stampExempt")}</dt>
                  <dd className="text-end" dir="ltr">{formatMoney(p.stampAmount, locale)}</dd>
                </>
              ) : null}
              <dt className="font-semibold">{t("totalReceived")}</dt><dd className="text-end font-semibold" dir="ltr">{formatMoney(p.total, locale)}</dd>
            </dl>
            {p.method === "ESPECES" ? <p className="text-sm">{t("settledInCash")}</p> : null}
            {p.notes ? <p className="whitespace-pre-line text-sm text-muted">{p.notes}</p> : null}
            {p.stampRuleStatus === "UNVERIFIED" ? <p className="text-xs text-muted print:hidden">{t("stampUnverified")}</p> : null}
          </article>
        </CardBody>
      </Card>
      <AttachmentsCard ctx={ctx} target="payment" entityId={p.id} />
    </>
  );
}
