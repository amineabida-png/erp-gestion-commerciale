import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getTicketSpec, listInvoiceCustomersSpec } from "@/modules/pos/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { CancelTicket, InvoiceTicket } from "./ticket-actions";

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/pos/tickets/${id}`);
  const t = await getTranslations("pos");
  const locale = (await getLocale()) as Locale;
  const d = await loadForPage(getTicketSpec, { id }, ctx);
  const m = (v: string) => formatMoney(v, locale);
  const open = d.status === "VALIDATED";
  const canInvoice = open && !d.invoice && ctx.permissions.has("pos.tickets.invoice");
  const customers = canInvoice ? await loadForPage(listInvoiceCustomersSpec, {}, ctx) : [];
  return (
    <>
      <PageHeader
        title={<span>{t("ticket")} <bdi dir="ltr">{d.number}</bdi></span>}
        description={<span>{formatDateTime(d.soldAt, locale)} · <bdi dir="ltr" className="font-mono">{d.register.code}</bdi> — {d.register.name}{d.offline ? ` · ${t("offlineMade")}` : ""}</span>}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`/print/pos/${d.id}?lang=${locale}`} className={buttonClass("secondary")}>{t("reprint")}</Link>
            {canInvoice ? <InvoiceTicket id={d.id} number={d.number} customers={customers} /> : null}
            {open && !d.invoice && ctx.permissions.has("pos.tickets.cancel") ? <CancelTicket id={d.id} number={d.number} /> : null}
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Badge tone={open ? "success" : "danger"}>{t(`status_${d.status}`)}</Badge>
        {d.cancelReason ? <span className="text-sm">{t("cancelReason")} : {d.cancelReason}</span> : null}
        {d.invoice ? <span className="text-sm">{t("invoice")} : <Link href={`/sales/invoices/${d.invoice.id}`} className="text-accent hover:underline" dir="ltr">{d.invoice.number}</Link></span> : null}
      </div>
      <Card className="mb-4 overflow-x-auto">
        <Table>
          <thead><Tr><Th>{t("reference")}</Th><Th>{t("designation")}</Th><Th className="text-end">{t("qty")}</Th><Th className="text-end">{t("unitPrice")}</Th><Th className="text-end">{t("discount")}</Th><Th className="text-end">{t("vatColumn")}</Th><Th className="text-end">{t("amountHt")}</Th></Tr></thead>
          <tbody>
            {d.lines.map((l) => (
              <Tr key={l.id}>
                <Td><bdi dir="ltr" className="font-mono">{l.reference}</bdi></Td>
                <Td>{l.description}{Number(l.stockShortage) ? <span className="ms-2 text-xs text-danger">{t("shortageOn", { qty: Number(l.stockShortage) })}</span> : null}</Td>
                <Td className="text-end tabular-nums" dir="ltr">{Number(l.quantity)}</Td>
                <Td className="text-end tabular-nums" dir="ltr">{m(l.unitPriceHt)}</Td>
                <Td className="text-end tabular-nums" dir="ltr">{Number(l.discountPercent) ? `${Number(l.discountPercent)} %` : "—"}</Td>
                <Td className="text-end tabular-nums" dir="ltr">{Number(l.vatRate)} %</Td>
                <Td className="text-end tabular-nums" dir="ltr">{m(l.lineHt)}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <Card className="max-w-md">
        <CardHeader title={t("totals")} />
        <dl className="space-y-1 px-5 py-4 text-sm">
          <div className="flex justify-between"><dt>{t("totalHt")}</dt><dd dir="ltr">{m(d.totalHt)}</dd></div>
          {d.vat.map((v) => <div key={v.vatCode} className="flex justify-between"><dt>{t("vatOn", { rate: Number(v.vatRate), base: m(v.baseHt) })}</dt><dd dir="ltr">{m(v.vatAmount)}</dd></div>)}
          <div className="flex justify-between font-semibold"><dt>{t("total")}</dt><dd dir="ltr">{m(d.totalTtc)}</dd></div>
          {Number(d.cashAmount) ? <div className="flex justify-between"><dt>{t("cash")}</dt><dd dir="ltr">{m(d.cashAmount)}</dd></div> : null}
          {Number(d.stampAmount) ? <div className="flex justify-between"><dt>{t("stamp")}</dt><dd dir="ltr">{m(d.stampAmount)}</dd></div> : null}
          {Number(d.cardAmount) ? <div className="flex justify-between"><dt>{t("card")}{d.cardReference ? ` (${d.cardReference})` : ""}</dt><dd dir="ltr">{m(d.cardAmount)}</dd></div> : null}
          {Number(d.cashAmount) ? <div className="flex justify-between"><dt>{t("change")}</dt><dd dir="ltr">{m(d.changeGiven)}</dd></div> : null}
        </dl>
      </Card>
    </>
  );
}
