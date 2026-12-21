import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { listInvoices, listPendingPayments } from "@/platform/admin/billing/queries";
import { getPlatformSettings } from "@/platform/admin/settings";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { CancelInvoiceButton, IssueDueButton, RecordPaymentButton, RejectPaymentButton, ValidatePaymentButton } from "./billing-actions";

const STATUSES = ["ISSUED", "PAID", "CANCELLED"] as const;
const TONE = { ISSUED: "warning", PAID: "success", CANCELLED: "neutral" } as const;

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const t = await getTranslations("billing");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const status = STATUSES.find((s) => s === sp.status);
  const page = Math.max(1, Number(sp.page) || 1);
  const pending = await listPendingPayments();
  const { rows, total, pageSize } = await listInvoices({ status, page });
  const settings = await getPlatformSettings();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const money = (v: string) => formatMoney(v, locale);
  const href = (p: number, s = status) => `/admin/billing?${new URLSearchParams({ ...(s ? { status: s } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={<IssueDueButton />} />
      {!settings?.rib ? (
        <p role="status" className="mb-4 rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm text-warning">
          {t("settingsMissing")} <Link href="/admin/settings" className="font-medium underline">{t("settingsLink")}</Link>
        </p>
      ) : null}

      <Card className="mb-4 overflow-x-auto">
        <CardHeader title={t("pendingTitle", { count: pending.length })} description={t("pendingHelp")} />
        {pending.length === 0 ? <p className="p-4 text-sm text-muted">{t("noPending")}</p> : (
          <Table>
            <thead><Tr><Th>{t("company")}</Th><Th>{t("invoice")}</Th><Th>{t("method")}</Th><Th>{t("reference")}</Th><Th>{t("paidOn")}</Th><Th className="text-end">{t("amount")}</Th><Th /></Tr></thead>
            <tbody>
              {pending.map((p) => (
                <Tr key={p.id}>
                  <Td><Link href={`/admin/tenants/${p.tenantId}`} className="text-accent hover:underline">{p.tenantName}</Link></Td>
                  <Td dir="ltr" className="font-mono text-sm">{p.invoiceNumber}</Td>
                  <Td className="text-sm">{t(`method_${p.method}`)}</Td>
                  <Td dir="ltr" className="text-sm">{p.reference}</Td>
                  <Td className="text-sm">{formatDate(p.paidOn, locale)}</Td>
                  <Td className="text-end tabular-nums">{money(p.amount)}<span className="block text-xs text-muted">{t("ofTtc", { ttc: money(p.invoiceTtc) })}</span>
                    {p.invoiceStatus === "ISSUED" ? <span className="block text-xs text-muted">{t("remaining", { amount: money(p.invoiceRemaining) })}</span> : <span className="block text-xs text-danger">{t("invoiceNoLongerDue")}</span>}</Td>
                  <Td className="text-end"><div className="inline-flex gap-2">{p.invoiceStatus === "ISSUED" ? <ValidatePaymentButton paymentId={p.id} label={`${p.invoiceNumber} — ${money(p.amount)}`} /> : null}<RejectPaymentButton paymentId={p.id} /></div></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card className="overflow-x-auto">
        <CardHeader
          title={t("invoicesTitle", { count: total })}
          actions={
            <nav aria-label={t("statusFilter")} className="flex gap-3 text-sm">
              <Link href={href(1, undefined)} className={!status ? "font-semibold" : "text-muted hover:text-foreground"}>{t("all")}</Link>
              {STATUSES.map((s) => <Link key={s} href={href(1, s)} className={status === s ? "font-semibold" : "text-muted hover:text-foreground"}>{t(`status_${s}`)}</Link>)}
            </nav>
          }
        />
        {rows.length === 0 ? <p className="p-4 text-sm text-muted">{t("noInvoices")}</p> : (
          <>
            <Table>
              <thead><Tr><Th>{t("number")}</Th><Th>{t("company")}</Th><Th>{t("issuedAt")}</Th><Th>{t("dueAt")}</Th><Th className="text-end">{t("amountTtc")}</Th><Th>{t("status")}</Th><Th /></Tr></thead>
              <tbody>
                {rows.map((i) => (
                  <Tr key={i.id}>
                    <Td><Link href={`/admin/billing/invoices/${i.id}`} dir="ltr" className="font-mono text-sm text-accent hover:underline">{i.number}</Link></Td>
                    <Td><Link href={`/admin/tenants/${i.tenantId}`} className="hover:underline">{i.tenantName}</Link></Td>
                    <Td className="text-sm">{formatDate(i.issuedAt, locale)}</Td>
                    <Td className="text-sm">{i.kind === "INVOICE" ? formatDate(i.dueAt, locale) : "—"}</Td>
                    <Td className="text-end tabular-nums">{money(i.amountTtc)}</Td>
                    <Td><Badge tone={i.kind === "CREDIT_NOTE" ? "neutral" : TONE[i.status]}>{i.kind === "CREDIT_NOTE" ? t("creditNote") : t(`status_${i.status}`)}</Badge></Td>
                    <Td className="text-end">
                      {i.kind === "INVOICE" && i.status === "ISSUED" ? (
                        <div className="inline-flex gap-2"><RecordPaymentButton invoiceId={i.id} amount={i.amountTtc} /><CancelInvoiceButton invoiceId={i.id} /></div>
                      ) : null}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <div className="flex items-center justify-between border-t border-border p-3 text-sm">
              {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
              <span className="text-muted">{tc("pageOf", { page, pages })}</span>
              {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
            </div>
          </>
        )}
      </Card>
    </>
  );
}
