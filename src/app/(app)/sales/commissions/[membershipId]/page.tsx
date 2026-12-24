import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { commissionStatementSpec } from "@/modules/sales/commissions";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { PrintButton } from "@/components/ui/print-button";
import { monthParam } from "../month";

export default async function StatementPage({ params, searchParams }: { params: Promise<{ membershipId: string }>; searchParams: Promise<{ month?: string }> }) {
  const { membershipId } = await params;
  const month = monthParam((await searchParams).month);
  const ctx = await pageContext(`/sales/commissions/${membershipId}`);
  const t = await getTranslations("commissions");
  const locale = (await getLocale()) as Locale;
  const s = await loadForPage(commissionStatementSpec, { membershipId, month }, ctx);
  const label = new Intl.DateTimeFormat(locale === "ar" ? "ar-MA" : locale === "en" ? "en-GB" : "fr-MA", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  return (
    <>
      <PageHeader title={t("statementTitle", { name: s.name })} description={label} actions={<PrintButton label={t("print")} />} />
      <p className="mb-4 text-sm print:hidden"><Link href={`/sales/commissions?month=${month}`} className="text-accent hover:underline">{t("backToCommissions")}</Link></p>
      <Card className="mb-4"><CardBody>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div><dt className="text-sm text-muted">{t("collectedHt")}</dt><dd className="text-lg font-semibold tabular-nums" dir="ltr">{formatMoney(s.collectedHt, locale)}</dd></div>
          <div><dt className="text-sm text-muted">{t("commission")}</dt><dd className="text-lg font-semibold tabular-nums" dir="ltr">{formatMoney(s.payout?.amount ?? s.commission, locale)}</dd></div>
          <div><dt className="text-sm text-muted">{t("payment")}</dt><dd>{s.payout ? `${t("paidOn", { date: formatDate(s.payout.paidAt, locale) })}${s.payout.reference ? ` · ${s.payout.reference}` : ""}` : t("notPaid")}</dd></div>
        </dl>
        {s.payout && s.payout.amount !== s.commission ? <p className="mt-3 text-sm text-warning">{t("frozenHelp", { amount: formatMoney(s.commission, locale) })}</p> : null}
      </CardBody></Card>
      {s.details.length === 0 ? <p className="text-sm text-muted">{t("noPayments")}</p> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("paymentDate")}</Th><Th>{t("paymentNumber")}</Th><Th>{t("invoice")}</Th><Th>{t("customer")}</Th><Th className="text-end">{t("collectedTtc")}</Th><Th className="text-end">{t("collectedHt")}</Th><Th className="text-end">{t("commission")}</Th></Tr></thead>
            <tbody>
              {s.details.map((d, i) => (
                <Tr key={i}>
                  <Td className="whitespace-nowrap">{formatDate(d.paymentDate, locale)}{d.cancelled ? <span className="ms-2 text-xs text-danger">{t("cancelledPayment")}</span> : null}</Td>
                  <Td dir="ltr" className="font-mono text-sm">{d.paymentNumber}</Td>
                  <Td><Link href={`/sales/invoices/${d.invoiceId}`} className="font-mono text-sm text-accent hover:underline" dir="ltr">{d.invoiceNumber}</Link></Td>
                  <Td>{d.customer}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(d.collectedTtc, locale)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(d.collectedHt, locale)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(d.commission, locale)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
