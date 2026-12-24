"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { decodeFieldMessage } from "@/platform/actions/field-message";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { normalizeAmount } from "@/lib/money";
import { computeTotals, lineAmountHt } from "@/modules/sales/totals";
import { createPurchaseDraftAction, updatePurchaseDraftAction } from "@/modules/purchases/documents/actions";
import type { PurchaseDocDetail, PurchaseEditorOptions } from "@/modules/purchases/documents/specs";
import { PURCHASE_DOC_CONFIG, SUPPLIER_DOCS, type PurchaseDocType } from "@/modules/purchases/documents/types";
import { MAX_LINES, PAYMENT_MODES } from "@/modules/sales/documents/types";
import { UNITS } from "@/modules/catalog/units";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { toast } from "@/components/ui/toast";

type Line = { key: string; productId: string; description: string; unit: string; quantity: string; unitPriceHt: string; discountPercent: string; vatCode: string; sourceLineId: string };

let seq = 0;
const newKey = () => `p${++seq}`;
const NUM = /^\d+(\.\d+)?$/;
const isNum = (s: string) => NUM.test(normalizeAmount(s));
const lineIsComplete = (l: Line) => isNum(l.quantity) && isNum(l.unitPriceHt) && isNum(l.discountPercent || "0");

export function PurchaseEditor({ type, options, doc, today }: { type: PurchaseDocType; options: PurchaseEditorOptions; doc?: PurchaseDocDetail; today: string }) {
  const t = useTranslations("purchases");
  const ts = useTranslations("sales");
  const tu = useTranslations("units");
  const tr = useTranslations();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [supplierId, setSupplierId] = useState(doc?.supplierId ?? "");
  const [date, setDate] = useState(doc?.date ?? today);
  const [supplierReference, setSupplierReference] = useState(doc?.supplierReference ?? "");
  const [deliveryDate, setDeliveryDate] = useState(doc?.deliveryDate ?? "");
  const [paymentMode, setPaymentMode] = useState(doc?.paymentMode ?? "");
  const [notes, setNotes] = useState(doc?.notes ?? "");
  const [lines, setLines] = useState<Line[]>(() => (doc?.lines ?? []).map((l) => ({
    key: newKey(), productId: l.productId ?? "", description: l.description, unit: l.unit, quantity: l.quantity, unitPriceHt: l.unitPriceHt,
    discountPercent: l.discountPercent, vatCode: l.vatCode, sourceLineId: l.sourceLineId ?? "",
  })));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);
  const msg = (k: string, p?: Record<string, string | number>) => (tr.has(k) ? tr(k, p) : tr("errors.generic"));
  const rateOf = (code: string) => options.vatRates.find((v) => v.code === code)?.ratePercent;
  // A credit note keeps its invoice's rates and prices: only quantities change.
  const isCredit = type === "CREDIT_NOTE";
  const savedRate = new Map((doc?.lines ?? []).map((l) => [l.sourceLineId ?? l.id, l.vatRate]));
  const supplierDoc = SUPPLIER_DOCS.includes(type);

  const preview = useMemo(() => computeTotals(lines.filter(lineIsComplete).map((l) => ({
    quantity: normalizeAmount(l.quantity), unitPriceHt: normalizeAmount(l.unitPriceHt), discountPercent: normalizeAmount(l.discountPercent || "0"),
    vatCode: l.vatCode, vatRate: (isCredit ? savedRate.get(l.sourceLineId) : undefined) ?? rateOf(l.vatCode) ?? "0",
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }))), [lines]);

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const pickProduct = (key: string, productId: string) => {
    const p = options.products.find((x) => x.id === productId);
    update(key, p ? { productId, description: p.name, unit: p.unit, unitPriceHt: p.purchasePriceHt ?? "", vatCode: p.vatCode } : { productId: "" });
  };
  const addLine = () => setLines((ls) => [...ls, { key: newKey(), productId: "", description: "", unit: "UNIT", quantity: "1", unitPriceHt: "", discountPercent: "0", vatCode: options.vatRates[0]?.code ?? "", sourceLineId: "" }]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setErrors({});
    setFormError(undefined);
    const payload = {
      ...(doc ? { id: doc.id } : {}), supplierId, date, supplierReference, deliveryDate: type === "INVOICE" ? deliveryDate : "", paymentMode, notes,
      lines: lines.map((l) => ({ productId: l.productId, description: l.description, unit: l.unit, quantity: l.quantity, unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent, vatCode: l.vatCode, sourceLineId: l.sourceLineId })),
    };
    try {
      const res = doc ? await updatePurchaseDraftAction(type, payload) : await createPurchaseDraftAction(type, payload);
      if (!res.ok) {
        setErrors(Object.fromEntries(Object.entries(res.error.fieldErrors ?? {}).map(([k, v]) => [k.split(".")[0], (v ?? []).map((m) => { const d = decodeFieldMessage(m); return msg(d.key, d.params); })])));
        setFormError(msg(res.error.messageKey));
        return;
      }
      toast.success(ts("saved"));
      router.push(`/purchases/${PURCHASE_DOC_CONFIG[type].slug}/${res.data.id}`);
      router.refresh();
    } catch {
      setFormError(tr("errors.generic"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Card>
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormField id="supplierId" label={t("supplier")} required errors={errors.supplierId}>
            {(p) => (
              <Select {...p} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} disabled={!!doc?.sourceDocumentId}>
                <option value="">{t("chooseSupplier")}</option>
                {options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                {doc && !options.suppliers.some((s) => s.id === doc.supplierId) ? <option value={doc.supplierId}>{doc.supplierName}</option> : null}
              </Select>
            )}
          </FormField>
          <FormField id="date" label={ts("date")} required errors={errors.date}>
            {(p) => <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" />}
          </FormField>
          <FormField id="supplierReference" label={t(supplierDoc ? `supplierReference_${type}` : "supplierReferenceOther")} help={supplierDoc ? t("supplierReferenceHelp") : undefined}
            required={supplierDoc} errors={errors.supplierReference}>
            {(p) => <Input {...p} value={supplierReference} onChange={(e) => setSupplierReference(e.target.value)} maxLength={60} dir="ltr" />}
          </FormField>
          {type === "INVOICE" ? (
            <FormField id="deliveryDate" label={ts("deliveryDate")} help={ts("deliveryDateHelpPurchase")} errors={errors.deliveryDate}>
              {(p) => <Input {...p} type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} dir="ltr" />}
            </FormField>
          ) : null}
          <FormField id="paymentMode" label={ts("paymentMode")} errors={errors.paymentMode}>
            {(p) => (
              <Select {...p} value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
                <option value="">{ts("paymentModeNone")}</option>
                {PAYMENT_MODES.map((m) => <option key={m} value={m}>{ts(`payment_${m}`)}</option>)}
              </Select>
            )}
          </FormField>
        </CardBody>
      </Card>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-sm">
          <caption className="sr-only">{ts("lines")}</caption>
          <thead className="bg-surface text-xs text-muted">
            <tr>
              <th scope="col" className="px-2 py-2 text-start">{ts("product")}</th>
              <th scope="col" className="px-2 py-2 text-start">{ts("description")}</th>
              <th scope="col" className="px-2 py-2 text-start">{ts("unit")}</th>
              <th scope="col" className="px-2 py-2 text-end">{ts("quantity")}</th>
              <th scope="col" className="px-2 py-2 text-end">{t("unitCostHt")}</th>
              <th scope="col" className="px-2 py-2 text-end">{ts("discount")}</th>
              <th scope="col" className="px-2 py-2 text-start">{ts("vat")}</th>
              <th scope="col" className="px-2 py-2 text-end">{ts("lineHt")}</th>
              <th scope="col" className="px-2 py-2"><span className="sr-only">{ts("removeLine")}</span></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const locked = isCredit && !!l.sourceLineId;
              const lineHt = lineIsComplete(l)
                ? lineAmountHt({ quantity: normalizeAmount(l.quantity), unitPriceHt: normalizeAmount(l.unitPriceHt), discountPercent: normalizeAmount(l.discountPercent || "0") }).toFixed(2)
                : null;
              const label = (k: string, ns = ts) => `${ns(k)} — ${ts("lineN", { n: i + 1 })}`;
              return (
                <tr key={l.key} className="border-t border-border align-top">
                  <td className="px-2 py-2">
                    <Select aria-label={label("product")} value={l.productId} onChange={(e) => pickProduct(l.key, e.target.value)} disabled={!!l.sourceLineId} className="min-w-40">
                      <option value="">{ts("freeText")}</option>
                      {options.products.map((p) => <option key={p.id} value={p.id}>{p.reference} — {p.name}</option>)}
                      {l.productId && !options.products.some((p) => p.id === l.productId) ? <option value={l.productId}>{l.description}</option> : null}
                    </Select>
                  </td>
                  <td className="px-2 py-2"><Input aria-label={label("description")} value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} className="min-w-48" /></td>
                  <td className="px-2 py-2">
                    <Select aria-label={label("unit")} value={l.unit} onChange={(e) => update(l.key, { unit: e.target.value })} disabled={locked} className="min-w-28">
                      {UNITS.map((u) => <option key={u} value={u}>{tu(u)}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2"><Input aria-label={label("quantity")} inputMode="decimal" dir="ltr" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className="w-24 text-end" /></td>
                  <td className="px-2 py-2"><Input aria-label={label("unitCostHt", t)} inputMode="decimal" dir="ltr" value={l.unitPriceHt} disabled={locked} onChange={(e) => update(l.key, { unitPriceHt: e.target.value })} className="w-28 text-end" /></td>
                  <td className="px-2 py-2"><Input aria-label={label("discount")} inputMode="decimal" dir="ltr" value={l.discountPercent} disabled={locked} onChange={(e) => update(l.key, { discountPercent: e.target.value })} className="w-20 text-end" /></td>
                  <td className="px-2 py-2">
                    <Select aria-label={label("vat")} value={l.vatCode} disabled={locked} onChange={(e) => update(l.key, { vatCode: e.target.value })} className="min-w-32">
                      {options.vatRates.map((v) => <option key={v.code} value={v.code}>{v.label[locale] ?? v.label.fr ?? v.code}</option>)}
                      {!options.vatRates.some((v) => v.code === l.vatCode) && l.vatCode ? <option value={l.vatCode}>{l.vatCode}</option> : null}
                    </Select>
                  </td>
                  <td className="px-2 py-2 text-end tabular-nums" dir="ltr">{lineHt ? formatMoney(lineHt, locale) : "—"}</td>
                  <td className="px-2 py-2">
                    <Button type="button" variant="ghost" size="sm" aria-label={label("removeLine")} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-border p-3">
          {isCredit ? <p className="text-sm text-muted">{t("creditLinesHelp")}</p> : (
            <Button type="button" variant="secondary" size="sm" onClick={addLine} disabled={lines.length >= MAX_LINES}>
              <Plus className="h-4 w-4" aria-hidden />{ts("addLine")}
            </Button>
          )}
          {errors.lines?.length ? <p className="text-sm text-danger" role="alert">{errors.lines.join(" ")}</p> : null}
          <dl className="ms-auto grid grid-cols-2 gap-x-6 gap-y-1 text-sm tabular-nums">
            <dt className="text-muted">{ts("totalHt")}</dt><dd className="text-end" dir="ltr">{formatMoney(preview.totalHt, locale)}</dd>
            {preview.vat.map((v) => (
              <div key={v.vatCode} className="contents">
                <dt className="text-muted">{Number(v.vatRate) ? ts("vatAt", { rate: Number(v.vatRate) }) : ts("exemptBase")}</dt>
                <dd className="text-end" dir="ltr">{formatMoney(Number(v.vatRate) ? v.vatAmount : v.baseHt, locale)}</dd>
              </div>
            ))}
            <dt className="font-semibold">{ts("totalTtc")}</dt><dd className="text-end font-semibold" dir="ltr">{formatMoney(preview.totalTtc, locale)}</dd>
          </dl>
        </div>
      </Card>

      <Card>
        <CardBody>
          <FormField id="notes" label={ts("notes")} errors={errors.notes}>
            {(p) => <Textarea {...p} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />}
          </FormField>
        </CardBody>
      </Card>

      {formError ? <p className="text-sm text-danger" role="alert">{formError}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={pending}>{pending ? ts("saving") : ts("saveDraft")}</Button>
      </div>
    </form>
  );
}
