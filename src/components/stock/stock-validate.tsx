"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import Decimal from "decimal.js";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form-field";
import { toast } from "@/components/ui/toast";
import type { ActionResult } from "@/platform/actions/errors";
import type { StockValidation } from "@/modules/inventory/specs";

type Props<O> = {
  mode: "delivery" | "receipt"; id: string; data: StockValidation | null;
  label: string; title: string; message: string; successMessage: string;
  action: (raw: unknown) => Promise<ActionResult<O>>;
};
type EntryRow = { key: number; number: string; expiryDate: string; quantity: string };

/** FEFO proposal: the lots of the warehouse (already sorted) take the quantity in turn. */
function fefo(data: StockValidation, warehouseId: string) {
  const out: Record<string, Record<string, string>> = {};
  for (const p of data.products.filter((x) => x.tracking !== "NONE")) {
    let left = new Decimal(p.quantity);
    out[p.id] = {};
    for (const l of data.lots.filter((x) => x.productId === p.id && x.warehouseId === warehouseId)) {
      const take = Decimal.min(left, l.quantity);
      out[p.id][l.lotId] = take.gt(0) ? String(Number(take.toFixed(3))) : "";
      left = left.minus(take);
    }
  }
  return out;
}

/**
 * Validation of a delivery note or a goods receipt: warehouse (when the company has several) and lots of the products
 * tracked by lot. Without either, the usual confirmation.
 */
export function StockValidate<O>({ mode, id, data, label, title, message, successMessage, action }: Props<O>) {
  const t = useTranslations("stockValidate");
  const tr = useTranslations();
  const router = useRouter();
  const tracked = data?.products.filter((p) => p.tracking !== "NONE") ?? [];
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [warehouseId, setWarehouseId] = useState(data?.mainId ?? "");
  const [alloc, setAlloc] = useState(() => (data ? fefo(data, data.mainId) : {}));
  const [entries, setEntries] = useState<Record<string, EntryRow[]>>(() => Object.fromEntries(tracked.map((p) => [p.id, [{ key: 0, number: "", expiryDate: "", quantity: p.tracking === "SERIAL" ? "1" : String(Number(p.quantity)) }]])));
  const [serials, setSerials] = useState<Record<string, string>>({});

  if (!data || (data.warehouses.length < 2 && tracked.length === 0)) {
    return <ConfirmAction label={label} title={title} message={message} confirmLabel={label} variant="primary" action={action} payload={{ id }} successMessage={successMessage} />;
  }

  function lotsPayload() {
    if (mode === "delivery") {
      return tracked.flatMap((p) => Object.entries(alloc[p.id] ?? {}).filter(([, q]) => Number(q) > 0).map(([lotId, quantity]) => ({ productId: p.id, lotId, quantity })));
    }
    return tracked.flatMap((p) => p.tracking === "SERIAL"
      ? (serials[p.id] ?? "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean).map((number) => ({ productId: p.id, number, quantity: "1" }))
      : (entries[p.id] ?? []).filter((e) => e.number.trim()).map((e) => ({ productId: p.id, number: e.number.trim(), expiryDate: e.expiryDate || undefined, quantity: e.quantity })));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(undefined);
    let res: ActionResult<O>;
    try {
      res = await action({ id, warehouseId, lots: JSON.stringify(lotsPayload()) });
    } catch {
      setError(tr("errors.generic"));
      return;
    } finally {
      setPending(false);
    }
    if (!res.ok) { setError(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic")); return; }
    toast.success(successMessage);
    setOpen(false);
    router.refresh();
  }

  const setEntry = (productId: string, key: number, patch: Partial<EntryRow>) => setEntries((m) => ({ ...m, [productId]: m[productId].map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} description={message} trigger={<Button>{label}</Button>}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {error ? <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{error}</p> : null}
        {data.warehouses.length > 1 ? (
          <label className="grid gap-1 text-sm"><span className="font-medium">{t(mode === "delivery" ? "fromWarehouse" : "toWarehouse")}</span>
            <Select value={warehouseId} onChange={(e) => { setWarehouseId(e.target.value); setAlloc(fefo(data, e.target.value)); }}>
              {data.warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}{w.id === data.mainId ? ` (${t("main")})` : ""}</option>)}
            </Select>
          </label>
        ) : null}
        {tracked.map((p) => (
          <fieldset key={p.id} className="space-y-2 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-semibold"><span dir="ltr" className="font-mono">{p.reference}</span> — {p.name} · {t("toPlace", { quantity: Number(p.quantity) })}</legend>
            {mode === "delivery" ? (
              <>
                <p className="text-xs text-muted">{t("fefoHelp")}</p>
                {data.lots.filter((l) => l.productId === p.id && l.warehouseId === warehouseId).map((l) => (
                  <label key={l.lotId} className="grid grid-cols-[1fr_8rem] items-center gap-2 text-sm">
                    <span><span dir="ltr" className="font-mono">{l.number}</span>{l.expiryDate ? <span className="text-muted"> · {t("expires", { date: l.expiryDate })}</span> : null} <span className="text-muted">({t("available", { quantity: Number(l.quantity) })})</span></span>
                    <Input aria-label={t("lotQuantity", { lot: l.number })} value={alloc[p.id]?.[l.lotId] ?? ""} onChange={(e) => setAlloc((a) => ({ ...a, [p.id]: { ...a[p.id], [l.lotId]: e.target.value } }))} inputMode="decimal" dir="ltr" />
                  </label>
                ))}
                {data.lots.every((l) => l.productId !== p.id || l.warehouseId !== warehouseId) ? <p className="text-sm text-danger">{t("noLotHere")}</p> : null}
              </>
            ) : p.tracking === "SERIAL" ? (
              <label className="grid gap-1 text-sm"><span>{t("serialsLabel")}</span>
                <Textarea value={serials[p.id] ?? ""} onChange={(e) => setSerials((m) => ({ ...m, [p.id]: e.target.value }))} rows={4} dir="ltr" />
              </label>
            ) : (
              <>
                {entries[p.id].map((r, i) => (
                  <div key={r.key} className="grid items-end gap-2 sm:grid-cols-[1.5fr_1.2fr_1fr_auto]">
                    <label className="grid gap-1 text-sm"><span>{t("lotNumber")}</span><Input aria-label={`${t("lotNumber")} ${p.reference} ${i + 1}`} value={r.number} onChange={(e) => setEntry(p.id, r.key, { number: e.target.value })} maxLength={60} dir="ltr" /></label>
                    <label className="grid gap-1 text-sm"><span>{t("expiryDate")}</span><Input aria-label={`${t("expiryDate")} ${p.reference} ${i + 1}`} type="date" value={r.expiryDate} onChange={(e) => setEntry(p.id, r.key, { expiryDate: e.target.value })} /></label>
                    <label className="grid gap-1 text-sm"><span>{t("quantity")}</span><Input aria-label={`${t("quantity")} ${p.reference} ${i + 1}`} value={r.quantity} onChange={(e) => setEntry(p.id, r.key, { quantity: e.target.value })} inputMode="decimal" dir="ltr" /></label>
                    <Button type="button" variant="ghost" aria-label={t("removeLot")} onClick={() => setEntries((m) => ({ ...m, [p.id]: m[p.id].length > 1 ? m[p.id].filter((x) => x.key !== r.key) : m[p.id] }))}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                  </div>
                ))}
                <Button type="button" variant="secondary" size="sm" onClick={() => setEntries((m) => ({ ...m, [p.id]: [...m[p.id], { key: Math.max(...m[p.id].map((x) => x.key)) + 1, number: "", expiryDate: "", quantity: "" }] }))}><Plus className="h-4 w-4" aria-hidden />{t("addLot")}</Button>
              </>
            )}
          </fieldset>
        ))}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>{tr("common.cancel")}</Button>
          <Button type="submit" loading={pending}>{label}</Button>
        </div>
      </form>
    </Dialog>
  );
}
