import Link from "next/link";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getSupplierPaymentSpec } from "@/modules/purchases/payments/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { CancelWithReason } from "../../_components/cancel-with-reason";

export default async function SupplierPaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/purchases/payments/${id}`);
  const t = await getTranslations("supplierPayments");
  const tp = await getTranslations("payments");
  const locale = (await getLocale()) as Locale;
  const p = await loadForPage(getSupplierPaymentSpec, { id }, ctx);
  const canCancel = p.status === "VALIDATED" && ctx.permissions.has("purchases.payments.cancel");
  return (
    <>
      <PageHeader title={`${t("payment")} ${p.number}`} actions={canCancel ? <CancelWithReason kind="payment" id={p.id} number={p.number} /> : null} />
      <p className="mb-4 flex flex-wrap gap-3 text-sm">
        <Badge tone={p.status === "VALIDATED" ? "success" : "danger"}>{tp(`status_${p.status}`)}</Badge>
        <Link href="/purchases/payments" className="text-accent hover:underline">{t("backToList")}</Link>
      </p>
      {p.status === "CANCELLED" ? (
        <p className="mb-4 flex items-start gap-2 rounded-md border border-danger/40 bg-danger-subtle p-3 text-sm text-danger" role="note">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{tp("cancelledOn", { date: p.cancelledAt ? formatDate(p.cancelledAt, locale) : "", reason: p.cancelReason ?? "" })}
        </p>
      ) : null}
      <Card>
        <CardBody className="space-y-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">{t("paidTo")}</dt><dd className="font-medium">{p.supplier.name}{p.supplier.ice ? <span className="block text-muted" dir="ltr">ICE {p.supplier.ice}</span> : null}</dd></div>
            <div><dt className="text-muted">{tp("date")}</dt><dd>{formatDate(p.date, locale, "UTC")}</dd></div>
            <div><dt className="text-muted">{tp("method")}</dt><dd>{tp(`method_${p.method}`)}{p.reference ? <span dir="ltr"> · {p.reference}</span> : null}{p.bankName ? ` · ${p.bankName}` : ""}{p.dueDate ? ` · ${tp("dueOn", { date: formatDate(p.dueDate, locale, "UTC") })}` : ""}</dd></div>
          </dl>
          {p.cashLimitAcknowledged ? <p className="text-sm text-warning">{t("cashLimitAcknowledged")}</p> : null}
          <Table>
            <thead><Tr><Th>{tp("invoice")}</Th><Th>{t("supplierReference")}</Th><Th className="text-end">{tp("amountApplied")}</Th></Tr></thead>
            <tbody>
              {p.allocations.map((a) => (
                <Tr key={a.invoiceId}>
                  <Td><Link href={`/purchases/invoices/${a.invoiceId}`} className="text-accent hover:underline" dir="ltr">{a.invoiceNumber}</Link></Td>
                  <Td dir="ltr">{a.supplierReference ?? "—"}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(a.amount, locale)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <dl className="ms-auto grid max-w-sm grid-cols-2 gap-x-6 text-sm tabular-nums">
            <dt className="font-semibold">{tp("amount")}</dt><dd className="text-end font-semibold" dir="ltr">{formatMoney(p.amount, locale)}</dd>
          </dl>
          {p.notes ? <p className="whitespace-pre-line text-sm text-muted">{p.notes}</p> : null}
        </CardBody>
      </Card>
      <AttachmentsCard ctx={ctx} target="supplier-payment" entityId={p.id} />
    </>
  );
}
