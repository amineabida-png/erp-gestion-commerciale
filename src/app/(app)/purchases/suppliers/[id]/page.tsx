import Link from "next/link";
import { PaymentTermState } from "@/components/payment-terms/term-card";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { listSupplierOpenInvoicesSpec } from "@/modules/purchases/payments/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { SupplierStatusAction } from "../supplier-form";

function Item({ label, value, ltr }: { label: string; value: string | null; ltr?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm" dir={ltr && value ? "ltr" : undefined}>{value ?? "—"}</dd>
    </div>
  );
}

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/purchases/suppliers/${id}`);
  const t = await getTranslations("suppliers");
  const tc = await getTranslations("common");
  const tp = await getTranslations("paymentTerms");
  const locale = (await getLocale()) as Locale;
  const s = await loadForPage(getSupplierSpec, { id }, ctx);
  const canUpdate = ctx.permissions.has("purchases.suppliers.update") && s.active;
  const canArchive = ctx.permissions.has("purchases.suppliers.delete");
  const open = ctx.permissions.has("purchases.payments.view") ? await loadForPage(listSupplierOpenInvoicesSpec, { supplierId: s.id }, ctx) : null;
  const canPay = ctx.permissions.has("purchases.payments.create");
  return (
    <>
      <PageHeader
        title={s.name}
        description={<span className="inline-flex flex-wrap items-center gap-2"><span className="font-mono text-xs" dir="ltr">{s.code}</span>{s.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("archived")}</Badge>}</span>}
        actions={
          <>
            <Link href="/purchases/suppliers" className={buttonClass("ghost")}>{t("backToList")}</Link>
            {canUpdate ? <Link href={`/purchases/suppliers/${s.id}/edit`} className={buttonClass("secondary")}>{tc("edit")}</Link> : null}
            {canArchive ? <SupplierStatusAction id={s.id} active={s.active} /> : null}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("sectionLegal")} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Item label={t("tradeName")} value={s.tradeName} />
              <Item label={t("ice")} value={s.ice} ltr />
              <Item label={t("ifNumber")} value={s.ifNumber} ltr />
              <Item label={t("rcNumber")} value={s.rcNumber ? `${s.rcNumber}${s.rcCity ? ` (${s.rcCity})` : ""}` : null} />
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("sectionContact")} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Item label={t("contactName")} value={s.contactName} />
              <Item label={t("phone")} value={s.phone} ltr />
              <Item label={t("email")} value={s.email} ltr />
              <Item label={t("address")} value={[s.address, s.city].filter(Boolean).join(", ") || null} />
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("sectionPayment")} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Item label={t("bankName")} value={s.bankName} />
              <Item label={t("rib")} value={s.rib} ltr />
              <div className="sm:col-span-2"><dt className="text-xs text-muted">{t("paymentTermDays")}</dt><dd className="mt-0.5 text-sm"><PaymentTermState term={s.term} target="supplier" id={s.id} canDecide={ctx.permissions.has("purchases.suppliers.validate")} />
                {s.periodicBilling ? <p className="mt-1 text-xs text-muted">{tp("periodicOn")}</p> : null}</dd></div>
              <Item label={t("notes")} value={s.notes} />
            </dl>
          </CardBody>
        </Card>
        {open ? (
          <Card>
            <CardHeader title={t("openInvoices")} actions={canPay && open.length ? <Link href={`/purchases/payments/new?supplierId=${s.id}`} className={buttonClass("secondary", "sm")}>{t("pay")}</Link> : null} />
            {open.length === 0 ? <CardBody><p className="text-sm text-muted">{t("noOpenInvoice")}</p></CardBody> : (
              <div className="overflow-x-auto">
                <Table>
                  <thead><Tr><Th>{t("invoice")}</Th><Th>{t("dueDate")}</Th><Th className="text-end">{t("remaining")}</Th></Tr></thead>
                  <tbody>
                    {open.map((i) => (
                      <Tr key={i.id}>
                        <Td><Link href={`/purchases/invoices/${i.id}`} className="text-accent hover:underline" dir="ltr">{i.number}</Link>{i.supplierReference ? <span className="ms-2 text-xs text-muted" dir="ltr">{i.supplierReference}</span> : null}</Td>
                        <Td dir="ltr">{i.dueDate ? i.dueDate.toISOString().slice(0, 10) : "—"}</Td>
                        <Td className="text-end tabular-nums" dir="ltr">{formatMoney(i.remaining, locale)}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </Card>
        ) : null}
      </div>
      <AttachmentsCard ctx={ctx} target="supplier" entityId={s.id} />
    </>
  );
}
