import Link from "next/link";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { stockValidationData, documentStock } from "@/components/stock/load-validation";
import { DocumentStockCard } from "@/components/stock/document-stock-card";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, FileText, Plus } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { salesPermission, salesSpecs } from "@/modules/sales/documents/specs";
import { salesRemaining, TRANSFORMS } from "@/modules/sales/documents/transform";
import { SALES_DOC_CONFIG, type SalesDocType } from "@/modules/sales/documents/types";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";
import { DocumentEditor } from "./document-editor";
import { PdfLinks } from "@/components/ui/pdf-links";
import { DocumentActions } from "./document-actions";
import { InvoicePayments } from "./invoice-payments";
import { InvoiceLawCard } from "@/components/payment-terms/invoice-law-card";

const STATUSES = ["DRAFT", "VALIDATED", "CANCELLED"] as const;
type Status = (typeof STATUSES)[number];
const tone = (s: Status) => (s === "VALIDATED" ? "success" : s === "CANCELLED" ? "danger" : "neutral") as "success" | "danger" | "neutral";
const base = (type: SalesDocType) => `/sales/${SALES_DOC_CONFIG[type].slug}`;

export async function SalesListPage({ type, searchParams }: { type: SalesDocType; searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext(base(type));
  const t = await getTranslations("sales");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const status = STATUSES.find((s) => s === sp.status);
  const q = (sp.q ?? "").slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(salesSpecs[type].list, { q, status, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `${base(type)}?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  // Credit notes are only created from an invoice (CGI art. 145: an invoice is corrected by a credit note).
  const canCreate = type !== "CREDIT_NOTE" && ctx.permissions.has(salesPermission(type, "create"));

  return (
    <>
      <PageHeader
        title={t(`type_${type}_plural`)}
        description={t(`type_${type}_description`)}
        actions={canCreate ? <Link href={`${base(type)}/new`} className={buttonClass()}><Plus className="h-4 w-4" aria-hidden />{t(`new_${type}`)}</Link> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")} className="max-w-sm" />
        <Select name="status" defaultValue={status ?? ""} aria-label={t("statusFilter")} className="max-w-48">
          <option value="">{t("allStatuses")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{t("search")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<FileText className="h-8 w-8" />} title={t("empty")} description={q || status ? t("emptySearch") : t(`empty_${type}`)} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead>
              <Tr><Th>{t("number")}</Th><Th>{t("date")}</Th><Th>{t("customer")}</Th><Th className="text-end">{t("totalTtc")}</Th><Th>{tc("status")}</Th></Tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`${base(type)}/${r.id}`} className="font-medium text-accent hover:underline" dir="ltr">{r.number ?? t("draftNoNumber")}</Link></Td>
                  <Td className="whitespace-nowrap" dir="ltr">{r.date}</Td>
                  <Td>{r.customerName}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.totalTtc, locale)}</Td>
                  <Td><Badge tone={tone(r.status)}>{t(`status_${r.status}`)}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{t("total", { count: total })} · {tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      )}
    </>
  );
}

export async function SalesNewPage({ type }: { type: SalesDocType }) {
  const ctx = await pageContext(`${base(type)}/new`);
  const t = await getTranslations("sales");
  const options = await loadForPage(salesSpecs[type].options, {}, ctx);
  return (
    <>
      <PageHeader title={t(`new_${type}`)} description={t("draftHelp")} />
      <DocumentEditor type={type} options={options} today={casablancaToday().toISOString().slice(0, 10)} />
    </>
  );
}

function Item({ label, value, ltr }: { label: string; value: string | null | undefined; ltr?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm" dir={ltr && value ? "ltr" : undefined}>{value || "—"}</dd>
    </div>
  );
}

export async function SalesDetailPage({ type, id }: { type: SalesDocType; id: string }) {
  const ctx = await pageContext(`${base(type)}/${id}`);
  const t = await getTranslations("sales");
  const tu = await getTranslations("units");
  const locale = (await getLocale()) as Locale;
  const d = await loadForPage(salesSpecs[type].get, { id }, ctx);
  const can = (action: string) => ctx.permissions.has(salesPermission(type, action));
  const editable = d.status === "DRAFT" && can("update");
  const options = editable ? await loadForPage(salesSpecs[type].options, {}, ctx) : null;
  const targets = d.status === "VALIDATED" ? TRANSFORMS[type].filter((target) => ctx.permissions.has(salesPermission(target, "create"))) : [];
  const remaining = targets.length && type !== "CREDIT_NOTE" ? await loadForPage(salesRemaining[type], { id }, ctx) : null;
  const seller = d.sellerSnapshot as Record<string, string | null> | null;
  const buyer = d.customerSnapshot as Record<string, string | null> | null;
  const src = d.sourceDocument;
  const stock = type === "DELIVERY" && d.status === "DRAFT" && can("validate") ? await stockValidationData(ctx, d.lines) : null;
  const moved = type === "DELIVERY" && d.status !== "DRAFT" ? await documentStock(ctx, { salesDocumentId: d.id }) : [];

  return (
    <>
      <PageHeader
        title={d.number ? `${t(`type_${type}`)} ${d.number}` : t("draftTitle", { type: t(`type_${type}`) })}
        description={src ? t("fromSource", { type: t(`type_${src.type}`), number: src.number ?? "" }) : undefined}
        actions={
          <DocumentActions
            type={type} id={d.id} status={d.status}
            canValidate={d.status === "DRAFT" && can("validate")}
            canDelete={d.status === "DRAFT" && can("update")}
            canCancel={d.status === "VALIDATED" && SALES_DOC_CONFIG[type].cancellable && can("cancel")}
            remaining={remaining ? { ...remaining, targets: targets } : null}
            stock={stock}
          />
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={tone(d.status)}>{t(`status_${d.status}`)}</Badge>
        {src ? <Link href={`${base(src.type)}/${src.id}`} className="text-sm text-accent hover:underline">{t("openSource")}</Link> : null}
        <Link href={base(type)} className="text-sm text-accent hover:underline">{t("backToList")}</Link>
        {!editable ? <PdfLinks href={`/print/sales/${SALES_DOC_CONFIG[type].slug}/${d.id}`} /> : null}
      </div>
      {d.usesUnverifiedRate ? (
        <p className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm text-warning" role="note">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />{t("unverifiedRates")}
        </p>
      ) : null}

      <DocumentStockCard rows={moved} />
      {editable && options ? (
        <DocumentEditor type={type} options={options} doc={d} today={d.date} />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={t("seller")} />
              <CardBody>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Item label={t("legalName")} value={seller?.legalName} />
                  <Item label="ICE" value={seller?.ice} ltr />
                  <Item label={t("ifNumber")} value={seller?.ifNumber} ltr />
                  <Item label={t("tpNumber")} value={seller?.tpNumber} ltr />
                  <Item label={t("rc")} value={seller?.rcNumber ? `${seller.rcNumber}${seller.rcCity ? ` — ${seller.rcCity}` : ""}` : null} ltr />
                  <Item label={t("address")} value={[seller?.address, seller?.city].filter(Boolean).join(", ")} />
                </dl>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t("customer")} />
              <CardBody>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Item label={t("legalName")} value={buyer?.name ?? d.customerName} />
                  <Item label="ICE" value={buyer?.ice} ltr />
                  <Item label={t("ifNumber")} value={buyer?.ifNumber} ltr />
                  <Item label={t("address")} value={[buyer?.billingAddress, buyer?.billingCity].filter(Boolean).join(", ")} />
                  <Item label={t("date")} value={d.date} ltr />
                  {d.dueDate ? <Item label={t("dueDate")} value={d.dueDate} ltr /> : null}
                  {d.validUntil ? <Item label={t("validUntil")} value={d.validUntil} ltr /> : null}
                  <Item label={t("paymentMode")} value={d.paymentMode ? t(`payment_${d.paymentMode}`) : null} />
                </dl>
              </CardBody>
            </Card>
          </div>
          {type === "INVOICE" && d.status === "VALIDATED" ? (
            <InvoiceLawCard side="sales" canEdit={can("update")} invoice={{
              id: d.id, date: d.date, deliveryDate: d.deliveryDate, termStart: d.termStart, dueDate: d.dueDate, inDispute: d.inDispute,
              isPublicEntity: (d.customerSnapshot as { isPublicEntity?: boolean } | null)?.isPublicEntity === true, serviceVerifiedAt: d.serviceVerifiedAt,
            }} />
          ) : null}
          <Card className="overflow-x-auto">
            <Table>
              <thead>
                <Tr>
                  <Th>{t("description")}</Th><Th>{t("unit")}</Th><Th className="text-end">{t("quantity")}</Th><Th className="text-end">{t("unitPriceHt")}</Th>
                  <Th className="text-end">{t("discount")}</Th><Th>{t("vat")}</Th><Th className="text-end">{t("lineHt")}</Th>
                </Tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <Tr key={l.id}>
                    <Td>{l.description}{l.vatExemptionReason ? <span className="block text-xs text-muted">{l.vatExemptionReason}</span> : null}</Td>
                    <Td>{tu(l.unit)}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{l.quantity}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{formatMoney(l.unitPriceHt, locale)}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{Number(l.discountPercent) ? `${Number(l.discountPercent)} %` : "—"}</Td>
                    <Td dir="ltr">{Number(l.vatRate) ? `${Number(l.vatRate)} %` : t("exempt")}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{formatMoney(l.lineHt, locale)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <dl className="ms-auto grid max-w-sm grid-cols-2 gap-x-6 gap-y-1 border-t border-border p-3 text-sm tabular-nums">
              <dt className="text-muted">{t("totalHt")}</dt><dd className="text-end" dir="ltr">{formatMoney(d.totalHt, locale)}</dd>
              {d.vatTotals.map((v) => (
                <div key={v.vatCode} className="contents">
                  <dt className="text-muted">{Number(v.vatRate) ? t("vatAt", { rate: Number(v.vatRate) }) : t("exemptBase")}</dt>
                  <dd className="text-end" dir="ltr">{formatMoney(Number(v.vatRate) ? v.vatAmount : v.baseHt, locale)}</dd>
                </div>
              ))}
              <dt className="font-semibold">{t("totalTtc")}</dt><dd className="text-end font-semibold" dir="ltr">{formatMoney(d.totalTtc, locale)}</dd>
            </dl>
          </Card>
          {d.notes ? <Card><CardBody><p className="whitespace-pre-line text-sm">{d.notes}</p></CardBody></Card> : null}
          {type === "INVOICE" && d.status === "VALIDATED" && ctx.permissions.has("sales.payments.view") ? <InvoicePayments id={d.id} customerId={d.customerId} ctx={ctx} /> : null}
        </div>
      )}
      <AttachmentsCard ctx={ctx} target={`sales-${type}`} entityId={d.id} />
    </>
  );
}
