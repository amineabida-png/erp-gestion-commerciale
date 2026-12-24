import Link from "next/link";
import { PaymentTermState } from "@/components/payment-terms/term-card";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getCustomerSpec } from "@/modules/crm/customers/specs";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { ContactDialog, RemoveContactButton } from "../contact-forms";
import { CustomerStatusAction } from "../customer-status-actions";

function Item({ label, value, ltr }: { label: string; value: string | null; ltr?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm" dir={ltr && value ? "ltr" : undefined}>{value ?? "—"}</dd>
    </div>
  );
}

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/customers/${id}`);
  const t = await getTranslations("customers");
  const tc = await getTranslations("common");
  const tp = await getTranslations("paymentTerms");
  const locale = (await getLocale()) as Locale;
  const c = await loadForPage(getCustomerSpec, { id }, ctx);
  const canUpdate = ctx.permissions.has("crm.customers.update") && c.active;
  const canArchive = ctx.permissions.has("crm.customers.delete");
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(", ") || null;

  return (
    <>
      <PageHeader
        title={c.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs" dir="ltr">{c.code}</span>
            <Badge tone="info">{t(`kind_${c.kind}`)}</Badge>
            {c.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("archived")}</Badge>}
          </span>
        }
        actions={
          <>
            <Link href="/customers" className={buttonClass("ghost")}>{t("backToList")}</Link>
            {canUpdate ? <Link href={`/customers/${c.id}/edit`} className={buttonClass("secondary")}>{tc("edit")}</Link> : null}
            {canArchive ? <CustomerStatusAction id={c.id} active={c.active} /> : null}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("sectionLegal")} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Item label={t("tradeName")} value={c.tradeName} />
              <Item label={t("ice")} value={c.ice} ltr />
              <Item label={t("ifNumber")} value={c.ifNumber} ltr />
              <Item label={t("rcNumber")} value={c.rcNumber ? `${c.rcNumber}${c.rcCity ? ` (${c.rcCity})` : ""}` : null} />
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("sectionContact")} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Item label={t("phone")} value={c.phone} ltr />
              <Item label={t("email")} value={c.email} ltr />
              <Item label={t("billingAddress")} value={join(c.billingAddress, c.billingCity)} />
              <Item label={t("deliveryAddress")} value={join(c.deliveryAddress, c.deliveryCity)} />
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("sectionTerms")} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><dt className="text-xs text-muted">{t("paymentTermDays")}</dt><dd className="mt-0.5 text-sm"><PaymentTermState term={c.term} target="customer" id={c.id} canDecide={ctx.permissions.has("crm.customers.validate")} />
                {c.periodicBilling ? <p className="mt-1 text-xs text-muted">{tp("periodicOn")}</p> : null}
                {c.isPublicEntity ? <p className="mt-1 text-xs text-muted">{t("isPublicEntityOn")}</p> : null}</dd></div>
              <Item label={t("creditLimitMad")} value={c.creditLimitMad ? formatMoney(c.creditLimitMad, locale) : t("noLimit")} />
              <Item label={t("salesRep")} value={c.salesRepName ? (c.salesRepActive ? c.salesRepName : `${c.salesRepName} (${t("salesRepDisabled")})`) : t("noSalesRep")} />
              {ctx.permissions.has("catalog.prices.view") ? <Item label={t("category")} value={c.categoryName ?? t("noCategory")} /> : null}
              <Item label={t("notes")} value={c.notes} />
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("contacts")} actions={canUpdate ? <ContactDialog customerId={c.id} /> : null} />
          {c.contacts.length === 0 ? (
            <CardBody><p className="text-sm text-muted">{t("noContacts")}</p></CardBody>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <thead><Tr><Th>{t("contactName")}</Th><Th>{t("jobTitle")}</Th><Th>{t("phone")}</Th><Th>{t("email")}</Th>{canUpdate ? <Th className="text-end">{tc("actions")}</Th> : null}</Tr></thead>
                <tbody>
                  {c.contacts.map((ct) => (
                    <Tr key={ct.id}>
                      <Td className="font-medium">{ct.name}</Td>
                      <Td>{ct.jobTitle ?? "—"}</Td>
                      <Td dir="ltr" className="text-sm">{ct.phone ?? "—"}</Td>
                      <Td dir="ltr" className="text-sm">{ct.email ?? "—"}</Td>
                      {canUpdate ? (
                        <Td className="text-end">
                          <div className="inline-flex gap-2">
                            <ContactDialog customerId={c.id} contact={ct} />
                            <RemoveContactButton customerId={c.id} contact={ct} />
                          </div>
                        </Td>
                      ) : null}
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>
      </div>
      <AttachmentsCard ctx={ctx} target="customer" entityId={c.id} />
    </>
  );
}
