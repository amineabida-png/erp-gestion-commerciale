import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Plus } from "lucide-react";
import type { RequestContext } from "@/platform/auth/context";
import { loadForPage } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getInvoiceBalanceSpec } from "@/modules/sales/payments/specs";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";

/** Balance of a validated invoice and the payments applied to it. */
export async function InvoicePayments({ id, customerId, ctx }: { id: string; customerId: string; ctx: RequestContext }) {
  const t = await getTranslations("payments");
  const locale = (await getLocale()) as Locale;
  const b = await loadForPage(getInvoiceBalanceSpec, { id }, ctx);
  const canPay = Number(b.remaining) > 0 && ctx.permissions.has("sales.payments.create");
  return (
    <Card className="overflow-x-auto">
      <CardHeader
        title={t("invoiceSection")}
        actions={canPay ? <Link href={`/sales/payments/new?customerId=${customerId}&invoiceId=${id}`} className={buttonClass("primary", "sm")}><Plus className="h-4 w-4" aria-hidden />{t("new")}</Link> : null}
      />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 px-5 py-3 text-sm tabular-nums sm:grid-cols-4">
        <div><dt className="text-muted">{t("totalTtc")}</dt><dd dir="ltr">{formatMoney(b.totalTtc, locale)}</dd></div>
        <div><dt className="text-muted">{t("credited")}</dt><dd dir="ltr">{formatMoney(b.credited, locale)}</dd></div>
        <div><dt className="text-muted">{t("paid")}</dt><dd dir="ltr">{formatMoney(b.paid, locale)}</dd></div>
        <div><dt className="text-muted">{t("remaining")}</dt><dd className="font-semibold" dir="ltr">{formatMoney(b.remaining, locale)} <Badge tone={b.status === "PAID" ? "success" : b.status === "PARTIAL" ? "warning" : "neutral"}>{t(`balance_${b.status}`)}</Badge></dd></div>
      </dl>
      {b.payments.length ? (
        <Table>
          <thead><Tr><Th>{t("number")}</Th><Th>{t("date")}</Th><Th>{t("method")}</Th><Th className="text-end">{t("amountApplied")}</Th><Th>{t("statusLabel")}</Th></Tr></thead>
          <tbody>
            {b.payments.map((p) => (
              <Tr key={p.id}>
                <Td><Link href={`/sales/payments/${p.id}`} className="text-accent hover:underline" dir="ltr">{p.number}</Link></Td>
                <Td>{formatDate(p.date, locale, "UTC")}</Td>
                <Td>{t(`method_${p.method}`)}</Td>
                <Td className="text-end tabular-nums" dir="ltr">{formatMoney(p.amount, locale)}</Td>
                <Td><Badge tone={p.status === "VALIDATED" ? "success" : "danger"}>{t(`status_${p.status}`)}</Badge></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      ) : <p className="px-4 pb-4 text-sm text-muted">{t("noPaymentYet")}</p>}
    </Card>
  );
}
