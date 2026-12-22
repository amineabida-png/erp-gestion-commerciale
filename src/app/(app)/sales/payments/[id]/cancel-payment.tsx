"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Textarea } from "@/components/ui/form-field";
import { cancelPaymentAction } from "@/modules/sales/payments/actions";

export function CancelPayment({ id, number }: { id: string; number: string }) {
  const t = useTranslations("payments");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("cancelTitle", { number })} trigger={<Button variant="danger">{t("cancel")}</Button>}>
      <ActionForm action={cancelPaymentAction} submitLabel={t("cancel")} submitVariant="danger" successMessage={t("cancelled")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, id })}>
        {(errors) => (
          <>
            <p className="text-sm text-muted">{t("cancelHelp")}</p>
            <FormField id="reason" label={t("cancelReason")} errors={errors.reason} required>{(p) => <Textarea {...p} name="reason" rows={3} />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
