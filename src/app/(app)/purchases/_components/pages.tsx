import Link from "next/link";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { stockValidationData, documentStock } from "@/components/stock/load-validation";
import { DocumentStockCard } from "@/components/stock/document-stock-card";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { FileText, Plus, Wallet } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { purchasePermission, purchaseSpecs } from "@/modules/purchases/documents/specs";
import { PURCHASE_TRANSFORMS, purchaseRemaining } from "@/modules/purchases/documents/transform";
import { PURCHASE_DOC_CONFIG, SUPPLIER_DOCS, type PurchaseDocType } from "@/modules/purchases/documents/types";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";
import { PdfLinks } from "@/components/ui/pdf-links";
import { PurchaseEditor } from "./purchase-editor";
import { PurchaseActions } from "./purchase-actions";
import { InvoiceLawCard } from "@/components/payment-terms/invoice-law-card";

const STATUSES = ["DRAFT", "VALIDATED", "CANCELLED"] as const;
type Status = (typeof STATUSES)[number];
const tone = (s: Status) => (s === "VALIDATED" ? "success" : s === "CANCELLED" ? "danger" : "neutral") as "success" | "danger" | "neutral";
const base = (type: PurchaseDocType) => `/purchases/${PURCHASE_DOC_CONFIG[type].slug}`;
/** Documents sent to the supplier get a printable sheet. */
const PRINTABLE: readonly PurchaseDocType[] = ["REQUEST", "ORDER"];

export async function PurchaseListPage({ type, searchParams }: { type: PurchaseDocType; searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext(base(type));
  const t = await getTranslations("purchases");
  const ts = await getTranslations("sales");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const status = STATUSES.find((s) => s === sp.status);
  const q = (sp.q ?? "").slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(purchaseSpecs[type].list, { q, status, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `${base(type)}?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  // A supplier credit note is only drawn from a validated supplier invoice.
  const canCreate = type !== "CREDIT_NOTE" && ctx.permissions.has(purchasePermission(type, "create"));
  const supplierDoc = SUPPLIER_DOCS.includes(type);

  return (
    <>
      <PageHeader
        title={t(`type_${type}_plural`)}
        description={t(`type_${type}_description`)}
        actions={canCreate ? <Link href={`${base(type)}/new`} className={buttonClass()}><Plus className="h-4 w-4" aria-hidden />{t(`new_${type}`)}</Link> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")} className="max-w-sm" />
        <Select name="status" defaultValue={status ?? ""} aria-label={ts("statusFilter")} className="max-w-48">
          <option value="">{ts("allStatuses")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{ts(`status_${s}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{ts("search")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<FileText className="h-8 w-8" />} title={ts("empty")} description={q || status ? ts("emptySearch") : t(`empty_${type}`)} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead>
              <Tr>
                <Th>{ts("number")}</Th>{supplierDoc ? <Th>{t(`supplierReference_${type}`)}</Th> : null}<Th>{ts("date")}</Th><Th>{t("supplier")}</Th>
                <Th className="text-end">{ts("totalTtc")}</Th><Th>{tc("status")}</Th>
              </Tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`${base(type)}/${r.id}`} className="font-medium text-accent hover:underline" dir="ltr">{r.number ?? ts("draftNoNumber")}</Link></Td>
                  {supplierDoc ? <Td dir="ltr">{r.supplierReference ?? "—"}</Td> : null}
                  <Td className="whitespace-nowrap" dir="ltr">{r.date}</Td>
                  <Td>{r.supplierName}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.totalTtc, locale)}</Td>
                  <Td><Badge tone={tone(r.status)}>{ts(`status_${r.status}`)}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{ts("total", { count: total })} · {tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      )}
    </>
  );
}

export async function PurchaseNewPage({ type }: { type: PurchaseDocType }) {
  if (type === "CREDIT_NOTE") notFound();
  const ctx = await pageContext(`${base(type)}/new`);
  const t = await getTranslations("purchases");
  const options = await loadForPage(purchaseSpecs[type].options, {}, ctx);
  return (
    <>
      <PageHeader title={t(`new_${type}`)} description={t("draftHelp")} />
      {options.suppliers.length === 0 ? (
        <Card className="mb-4"><CardBody><p className="text-sm text-muted">{t("noSupplier")} <Link href="/purchases/suppliers/new" className="text-accent hover:underline">{t("createSupplier")}</Link></p></CardBody></Card>
      ) : null}
      <PurchaseEditor type={type} options={options} today={casablancaToday().toISOString().slice(0, 10)} />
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

export async function PurchaseDetailPage({ type, id }: { type: PurchaseDocType; id: string }) {
  const ctx = await pageContext(`${base(type)}/${id}`);
  const t = await getTranslations("purchases");
  const ts = await getTranslations("sales");
  const tu = await getTranslations("units");
  const locale = (await getLocale()) as Locale;
  const d = await loadForPage(purchaseSpecs[type].get, { id }, ctx);
  const can = (action: string) => ctx.permissions.has(purchasePermission(type, action));
  const editable = d.status === "DRAFT" && can("update");
  const options = editable ? await loadForPage(purchaseSpecs[type].options, {}, ctx) : null;
  const targets = d.status === "VALIDATED" ? PURCHASE_TRANSFORMS[type].filter((target) => ctx.permissions.has(purchasePermission(target, "create"))) : [];
  const remaining = targets.length && type !== "CREDIT_NOTE" ? await loadForPage(purchaseRemaining[type], { id }, ctx) : null;
  const snap = d.supplierSnapshot as Record<string, string | number | null> | null;
  const sv = (k: string) => (snap?.[k] == null || snap[k] === "" ? null : String(snap[k]));
  const src = d.sourceDocument;
  const canPay = type === "INVOICE" && d.status === "VALIDATED" && Number(d.remaining) > 0 && ctx.permissions.has("purchases.payments.create");
  const stock = type === "RECEIPT" && d.status === "DRAFT" && can("validate") ? await stockValidationData(ctx, d.lines) : null;
  const moved = type === "RECEIPT" && d.status !== "DRAFT" ? await documentStock(ctx, { purchaseDocumentId: d.id }) : [];

  return (
    <>
      <PageHeader
        title={d.number ? `${t(`type_${type}`)} ${d.number}` : t("draftTitle", { type: t(`type_${type}`) })}
        description={src ? t("fromSource", { type: t(`type_${src.type}`), number: src.number ?? "" }) : undefined}
        actions={
          <PurchaseActions
            type={type} id={d.id}
            canValidate={d.status === "DRAFT" && can("validate")}
            canDelete={d.status === "DRAFT" && can("update")}
            canCancel={d.status === "VALIDATED" && PURCHASE_DOC_CONFIG[type].cancellable && can("cancel")}
            remaining={remaining ? { ...remaining, targets } : null}
            stock={stock}
          />
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={tone(d.status)}>{ts(`status_${d.status}`)}</Badge>
        {src ? <Link href={`${base(src.type)}/${src.id}`} className="text-sm text-accent hover:underline">{ts("openSource")}</Link> : null}
        <Link href={base(type)} className="text-sm text-accent hover:underline">{ts("backToList")}</Link>
        {!editable && PRINTABLE.includes(type) ? <PdfLinks href={`/print/purchases/${PURCHASE_DOC_CONFIG[type].slug}/${d.id}`} /> : null}
        {canPay ? <Link href={`/purchases/payments/new?supplierId=${d.supplierId}&invoiceId=${d.id}`} className={buttonClass("secondary", "sm")}><Wallet className="h-4 w-4" aria-hidden />{t("recordPayment")}</Link> : null}
      </div>
      {type === "RECEIPT" && d.status === "DRAFT" ? <p className="mb-4 text-sm text-muted">{t("receiptStockHelp")}</p> : null}

      <DocumentStockCard rows={moved} />
      {editable && options ? (
        <PurchaseEditor type={type} options={options} doc={d} today={d.date} />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={t("supplier")} />
              <CardBody>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Item label={ts("legalName")} value={sv("name") ?? d.supplierName} />
                  <Item label="ICE" value={sv("ice")} ltr />
                  <Item label={ts("ifNumber")} value={sv("ifNumber")} ltr />
                  <Item label={ts("rc")} value={sv("rcNumber") ? `${sv("rcNumber")}${sv("rcCity") ? ` — ${sv("rcCity")}` : ""}` : null} ltr />
                  <Item label={ts("address")} value={[sv("address"), sv("city")].filter(Boolean).join(", ")} />
                  {sv("rib") ? <Item label={t("rib")} value={`${sv("bankName") ?? ""} ${sv("rib")}`.trim()} ltr /> : null}
                </dl>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t("document")} />
              <CardBody>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Item label={ts("date")} value={d.date} ltr />
                  {SUPPLIER_DOCS.includes(type) ? <Item label={t(`supplierReference_${type}`)} value={d.supplierReference} ltr /> : d.supplierReference ? <Item label={t("supplierReferenceOther")} value={d.supplierReference} ltr /> : null}
                  {d.dueDate ? <Item label={ts("dueDate")} value={d.dueDate} ltr /> : null}
                  <Item label={ts("paymentMode")} value={d.paymentMode ? ts(`payment_${d.paymentMode}`) : null} />
                  {d.credited !== null && Number(d.credited) > 0 ? <Item label={t("credited")} value={formatMoney(d.credited, locale)} ltr /> : null}
                  {d.paid !== null ? <Item label={t("paid")} value={formatMoney(d.paid, locale)} ltr /> : null}
                  {d.remaining !== null ? <Item label={t("remainingToPay")} value={formatMoney(d.remaining, locale)} ltr /> : null}
                </dl>
              </CardBody>
            </Card>
          </div>
          {type === "INVOICE" && d.status === "VALIDATED" ? (
            <InvoiceLawCard side="purchases" canEdit={can("update")} invoice={{ id: d.id, date: d.date, deliveryDate: d.deliveryDate, termStart: d.termStart, dueDate: d.dueDate, inDispute: d.inDispute }} />
          ) : null}
          <Card className="overflow-x-auto">
            <Table>
              <thead>
                <Tr>
                  <Th>{ts("description")}</Th><Th>{ts("unit")}</Th><Th className="text-end">{ts("quantity")}</Th><Th className="text-end">{t("unitCostHt")}</Th>
                  <Th className="text-end">{ts("discount")}</Th><Th>{ts("vat")}</Th><Th className="text-end">{ts("lineHt")}</Th>
                </Tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <Tr key={l.id}>
                    <Td>{l.description}</Td>
                    <Td>{tu(l.unit)}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{l.quantity}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{formatMoney(l.unitPriceHt, locale)}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{Number(l.discountPercent) ? `${Number(l.discountPercent)} %` : "—"}</Td>
                    <Td dir="ltr">{Number(l.vatRate) ? `${Number(l.vatRate)} %` : ts("exempt")}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{formatMoney(l.lineHt, locale)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <dl className="ms-auto grid max-w-sm grid-cols-2 gap-x-6 gap-y-1 border-t border-border p-3 text-sm tabular-nums">
              <dt className="text-muted">{ts("totalHt")}</dt><dd className="text-end" dir="ltr">{formatMoney(d.totalHt, locale)}</dd>
              {d.vatTotals.map((v) => (
                <div key={v.vatCode} className="contents">
                  <dt className="text-muted">{Number(v.vatRate) ? ts("vatAt", { rate: Number(v.vatRate) }) : ts("exemptBase")}</dt>
                  <dd className="text-end" dir="ltr">{formatMoney(Number(v.vatRate) ? v.vatAmount : v.baseHt, locale)}</dd>
                </div>
              ))}
              <dt className="font-semibold">{ts("totalTtc")}</dt><dd className="text-end font-semibold" dir="ltr">{formatMoney(d.totalTtc, locale)}</dd>
            </dl>
          </Card>
          {d.notes ? <Card><CardBody><p className="whitespace-pre-line text-sm">{d.notes}</p></CardBody></Card> : null}
        </div>
      )}
      <AttachmentsCard ctx={ctx} target={`purchase-${type}`} entityId={d.id} />
    </>
  );
}
