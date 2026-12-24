"use client";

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
  cancelSalesDocumentAction, deleteSalesDraftAction, transformSalesDocumentAction, validateSalesDocumentAction,
} from "@/modules/sales/documents/actions";
import type { RemainingView } from "@/modules/sales/documents/transform";
import { SALES_DOC_CONFIG, type SalesDocType } from "@/modules/sales/documents/types";
import type { StockValidation } from "@/modules/inventory/specs";
import { StockValidate } from "@/components/stock/stock-validate";

export function DocumentActions({
  type, id, canValidate, canDelete, canCancel, remaining, stock,
}: {
  type: SalesDocType; id: string; status: string; canValidate: boolean; canDelete: boolean; canCancel: boolean;
  remaining: RemainingView | null; stock?: StockValidation | null;
}) {
  const t = useTranslations("sales");
  const router = useRouter();
  const list = `/sales/${SALES_DOC_CONFIG[type].slug}`;
  return (
    <div className="flex flex-wrap gap-2">
      {canValidate && type === "DELIVERY" ? (
        <StockValidate mode="delivery" id={id} data={stock ?? null} label={t("validate")} title={t("validateTitle")} message={t(`validateMessage_${type}`)}
          action={(raw) => validateSalesDocumentAction(type, raw)} successMessage={t("validated")} />
      ) : canValidate ? (
        <ConfirmAction label={t("validate")} title={t("validateTitle")} message={t(`validateMessage_${type}`)} confirmLabel={t("validate")} variant="primary"
          action={(raw) => validateSalesDocumentAction(type, raw)} payload={{ id }} successMessage={t("validated")} />
      ) : null}
      {canDelete ? (
        <ConfirmAction label={t("deleteDraft")} title={t("deleteTitle")} message={t("deleteMessage")} confirmLabel={t("deleteDraft")} variant="danger"
          action={async (raw) => { const r = await deleteSalesDraftAction(type, raw); if (r.ok) router.push(list); return r; }} payload={{ id }} successMessage={t("deleted")} />
      ) : null}
      {canCancel ? (
        <ConfirmAction label={t("cancelDocument")} title={t("cancelTitle")} message={t("cancelMessage")} confirmLabel={t("cancelDocument")} variant="danger"
          action={(raw) => cancelSalesDocumentAction(type, raw)} payload={{ id }} successMessage={t("cancelled")} />
      ) : null}
      {remaining?.targets.map((target) => (
        <TransformDialog key={target} sourceId={id} target={target}
          lines={remaining.lines.map((l) => ({ id: l.id, description: l.description, quantity: l.quantity, remaining: l.remaining[target] ?? "0" }))} />
      ))}
    </div>
  );
}

function TransformDialog({ sourceId, target, lines }: { sourceId: string; target: SalesDocType; lines: { id: string; description: string; quantity: string; remaining: string | null }[] }) {
  const t = useTranslations("sales");
  const tr = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, l.remaining ?? l.quantity])));
  const nothingLeft = lines.every((l) => l.remaining !== null && Number(l.remaining) <= 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(undefined);
    const chosen = lines.map((l) => ({ sourceLineId: l.id, quantity: normalizeAmount(qty[l.id] ?? "") })).filter((l) => l.quantity !== "" && Number(l.quantity) > 0);
    try {
      const res = await transformSalesDocumentAction(target, { sourceId, lines: chosen });
      if (!res.ok) {
        setError(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic"));
        return;
      }
      toast.success(t("transformed"));
      setOpen(false);
      router.push(`/sales/${SALES_DOC_CONFIG[target].slug}/${res.data.id}`);
    } catch {
      setError(tr("errors.generic"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen} title={t(`transformTo_${target}`)} description={t("transformHelp")}
      trigger={<Button variant="secondary" size="sm" disabled={nothingLeft} title={nothingLeft ? t("nothingRemaining") : undefined}><ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />{t(`transformTo_${target}`)}</Button>}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr><th scope="col" className="py-1 text-start">{t("description")}</th><th scope="col" className="py-1 text-end">{t("remaining")}</th><th scope="col" className="py-1 text-end">{t("quantity")}</th></tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="py-2">{l.description}</td>
                <td className="py-2 text-end tabular-nums" dir="ltr">{l.remaining ?? l.quantity}</td>
                <td className="py-2 text-end">
                  <Input aria-label={`${t("quantity")} — ${l.description}`} inputMode="decimal" dir="ltr" className="ms-auto w-24 text-end"
                    value={qty[l.id] ?? ""} onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="submit" disabled={pending}>{t("createDraftFromSource")}</Button>
        </div>
      </form>
    </Dialog>
  );
}
