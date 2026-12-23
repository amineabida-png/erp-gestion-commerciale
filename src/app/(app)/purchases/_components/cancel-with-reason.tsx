"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Textarea } from "@/components/ui/form-field";
import { cancelSupplierPaymentAction } from "@/modules/purchases/payments/actions";
import { cancelExpenseAction } from "@/modules/expenses/actions";

/** Cancels a supplier payment or an expense (never deleted): a reversal entry is generated and cash comes back into the session. */
export function CancelWithReason({ kind, id, number }: { kind: "payment" | "expense"; id: string; number: string }) {
  const tsp = useTranslations("supplierPayments");
  const t = useTranslations(kind === "payment" ? "supplierPayments" : "expenses");
  const tp = useTranslations("payments");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("cancelTitle", { number })} trigger={<Button variant="danger">{t("cancel")}</Button>}>
      <ActionForm action={kind === "payment" ? cancelSupplierPaymentAction : cancelExpenseAction} submitLabel={t("cancel")} submitVariant="danger" successMessage={t("cancelled")}
        onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, id })}>
        {(errors) => (
          <>
            <p className="text-sm text-muted">{tsp("cancelHelp")}</p>
            <FormField id="reason" label={tp("cancelReason")} errors={errors.reason} required>{(p) => <Textarea {...p} name="reason" rows={3} />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
