"use client";

import type { StockValidation } from "@/modules/inventory/specs";
import { StockValidate } from "@/components/stock/stock-validate";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-field";
import { toast } from "@/components/ui/toast";
import { normalizeAmount } from "@/lib/money";
import {
  cancelPurchaseDocumentAction, deletePurchaseDraftAction, transformPurchaseDocumentAction, validatePurchaseDocumentAction,
} from "@/modules/purchases/documents/actions";
import type { PurchaseRemainingView } from "@/modules/purchases/documents/transform";
import { PURCHASE_DOC_CONFIG, type PurchaseDocType } from "@/modules/purchases/documents/types";

export function PurchaseActions({ type, id, canValidate, canDelete, canCancel, remaining, stock }: {
  type: PurchaseDocType; id: string; canValidate: boolean; canDelete: boolean; canCancel: boolean; remaining: PurchaseRemainingView | null;
  stock?: StockValidation | null;
}) {
  const t = useTranslations("purchases");
  const ts = useTranslations("sales");
  const router = useRouter();
  const list = `/purchases/${PURCHASE_DOC_CONFIG[type].slug}`;
  return (
    <div className="flex flex-wrap gap-2">
      {canValidate && type === "RECEIPT" ? (
        <StockValidate mode="receipt" id={id} data={stock ?? null} label={ts("validate")} title={ts("validateTitle")} message={t(`validateMessage_${type}`)}
          action={(raw) => validatePurchaseDocumentAction(type, raw)} successMessage={ts("validated")} />
      ) : canValidate ? (
        <ConfirmAction label={ts("validate")} title={ts("validateTitle")} message={t(`validateMessage_${type}`)} confirmLabel={ts("validate")} variant="primary"
          action={(raw) => validatePurchaseDocumentAction(type, raw)} payload={{ id }} successMessage={ts("validated")} />
      ) : null}
      {canDelete ? (
        <ConfirmAction label={ts("deleteDraft")} title={ts("deleteTitle")} message={ts("deleteMessage")} confirmLabel={ts("deleteDraft")} variant="danger"
          action={async (raw) => { const r = await deletePurchaseDraftAction(type, raw); if (r.ok) router.push(list); return r; }} payload={{ id }} successMessage={ts("deleted")} />
      ) : null}
      {canCancel ? (
        <ConfirmAction label={ts("cancelDocument")} title={ts("cancelTitle")} message={t(`cancelMessage_${type}`)} confirmLabel={ts("cancelDocument")} variant="danger"
          action={(raw) => cancelPurchaseDocumentAction(type, raw)} payload={{ id }} successMessage={ts("cancelled")} />
      ) : null}
      {remaining?.targets.map((target) => (
        <TransformDialog key={target} sourceId={id} target={target}
          lines={remaining.lines.map((l) => ({ id: l.id, description: l.description, quantity: l.quantity, remaining: l.remaining[target] ?? "0" }))} />
      ))}
    </div>
  );
}

function TransformDialog({ sourceId, target, lines }: { sourceId: string; target: PurchaseDocType; lines: { id: string; description: string; quantity: string; remaining: string }[] }) {
  const t = useTranslations("purchases");
  const ts = useTranslations("sales");
  const tr = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, l.remaining])));
  const nothingLeft = lines.every((l) => Number(l.remaining) <= 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(undefined);
    const chosen = lines.map((l) => ({ sourceLineId: l.id, quantity: normalizeAmount(qty[l.id] ?? "") })).filter((l) => l.quantity !== "" && Number(l.quantity) > 0);
    try {
      const res = await transformPurchaseDocumentAction(target, { sourceId, lines: chosen });
      if (!res.ok) {
        setError(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic"));
        return;
      }
      toast.success(ts("transformed"));
      setOpen(false);
      router.push(`/purchases/${PURCHASE_DOC_CONFIG[target].slug}/${res.data.id}`);
    } catch {
      setError(tr("errors.generic"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen} title={t(`transformTo_${target}`)} description={ts("transformHelp")}
      trigger={<Button variant="secondary" size="sm" disabled={nothingLeft} title={nothingLeft ? ts("nothingRemaining") : undefined}><ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />{t(`transformTo_${target}`)}</Button>}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr><th scope="col" className="py-1 text-start">{ts("description")}</th><th scope="col" className="py-1 text-end">{ts("remaining")}</th><th scope="col" className="py-1 text-end">{ts("quantity")}</th></tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="py-2">{l.description}</td>
                <td className="py-2 text-end tabular-nums" dir="ltr">{l.remaining}</td>
                <td className="py-2 text-end">
                  <Input aria-label={`${ts("quantity")} — ${l.description}`} inputMode="decimal" dir="ltr" className="ms-auto w-24 text-end"
                    value={qty[l.id] ?? ""} onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="submit" disabled={pending}>{ts("createDraftFromSource")}</Button>
        </div>
      </form>
    </Dialog>
  );
}
