"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { saveTransferAction } from "@/modules/inventory/actions";
import type { LotChoice, Product, Warehouse } from "../stock-forms";

type Line = { key: number; productId: string; lotId: string; quantity: string };

export function TransferForm({ products, warehouses, lots, mainId, today, transfer }: {
  products: Product[]; warehouses: Warehouse[]; lots: LotChoice[]; mainId: string; today: string;
  transfer?: { id: string; fromWarehouseId: string; toWarehouseId: string; date: string; notes: string | null; lines: { productId: string; lotId: string | null; quantity: string }[] };
}) {
  const t = useTranslations("inventory");
  const router = useRouter();
  const [from, setFrom] = useState(transfer?.fromWarehouseId ?? mainId);
  const [to, setTo] = useState(transfer?.toWarehouseId ?? warehouses.find((w) => w.id !== mainId)?.id ?? "");
  const [lines, setLines] = useState<Line[]>(transfer?.lines.map((l, i) => ({ key: i, productId: l.productId, lotId: l.lotId ?? "", quantity: String(Number(l.quantity)) })) ?? [{ key: 0, productId: "", lotId: "", quantity: "" }]);
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  return (
    <ActionForm
      action={saveTransferAction}
      submitLabel={t("saveDraft")}
      successMessage={t("transferSaved")}
      transform={(o) => ({ ...o, id: transfer?.id, lines: JSON.stringify(lines.filter((l) => l.productId).map(({ productId, lotId, quantity }) => ({ productId, lotId, quantity }))) })}
      onSuccess={(d) => router.push(`/inventory/transfers/${d.id}`)}
    >
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="fromWarehouseId" label={t("fromWarehouse")} errors={errors.fromWarehouseId} required>
              {(p) => <Select {...p} name="fromWarehouseId" value={from} onChange={(e) => { setFrom(e.target.value); setLines((ls) => ls.map((l) => ({ ...l, lotId: "" }))); }}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select>}
            </FormField>
            <FormField id="toWarehouseId" label={t("toWarehouse")} errors={errors.toWarehouseId} required>
              {(p) => <Select {...p} name="toWarehouseId" value={to} onChange={(e) => setTo(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select>}
            </FormField>
            <FormField id="date" label={t("date")} errors={errors.date} required>{(p) => <Input {...p} name="date" type="date" defaultValue={transfer?.date ?? today} />}</FormField>
          </div>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">{t("transferLines")}</legend>
            {errors.lines ? <p role="alert" className="text-sm text-danger">{errors.lines.join(" ")}</p> : null}
            {lines.map((l, i) => {
              const p = products.find((x) => x.id === l.productId);
              const choices = lots.filter((c) => c.productId === l.productId && c.warehouseId === from);
              return (
                <div key={l.key} className="grid items-end gap-2 sm:grid-cols-[2fr_1.5fr_1fr_auto]">
                  <label className="grid gap-1 text-sm"><span>{t("product")} {i + 1}</span>
                    <Select aria-label={`${t("product")} ${i + 1}`} value={l.productId} onChange={(e) => set(l.key, { productId: e.target.value, lotId: "" })}>
                      <option value="">{t("chooseProduct")}</option>
                      {products.map((x) => <option key={x.id} value={x.id}>{x.reference} — {x.name}</option>)}
                    </Select>
                  </label>
                  <label className="grid gap-1 text-sm"><span>{t("lot")}</span>
                    {p && p.tracking !== "NONE" ? (
                      <Select aria-label={`${t("lot")} ${i + 1}`} value={l.lotId} onChange={(e) => set(l.key, { lotId: e.target.value })}>
                        <option value="">{t("lotFefo")}</option>
                        {choices.map((c) => <option key={c.lotId} value={c.lotId}>{c.number}{c.expiryDate ? ` · ${c.expiryDate}` : ""} ({Number(c.quantity)})</option>)}
                      </Select>
                    ) : <span className="py-2 text-muted">—</span>}
                  </label>
                  <label className="grid gap-1 text-sm"><span>{t("quantity")}</span>
                    <Input aria-label={`${t("quantity")} ${i + 1}`} value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value })} inputMode="decimal" dir="ltr" />
                  </label>
                  <Button type="button" variant="ghost" aria-label={t("removeLine")} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                </div>
              );
            })}
            <Button type="button" variant="secondary" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, productId: "", lotId: "", quantity: "" }])}><Plus className="h-4 w-4" aria-hidden />{t("addLine")}</Button>
          </fieldset>
          <FormField id="notes" label={t("notes")} errors={errors.notes}>{(p) => <Input {...p} name="notes" maxLength={300} defaultValue={transfer?.notes ?? ""} />}</FormField>
        </>
      )}
    </ActionForm>
  );
}
