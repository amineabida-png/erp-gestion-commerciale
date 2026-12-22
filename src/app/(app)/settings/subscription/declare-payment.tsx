"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { declarePaymentAction } from "@/modules/billing/actions";

export function DeclarePaymentDialog({ invoices }: { invoices: { id: string; label: string; amount: string }[] }) {
  const t = useTranslations("subscription");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("declareTitle")} description={t("declareHelp")} trigger={<Button>{t("declare")}</Button>}>
      <ActionForm action={declarePaymentAction} submitLabel={t("declare")} successMessage={t("declared")} onSuccess={() => { setOpen(false); router.refresh(); }}>
        {(errors) => (
          <div className="grid gap-4">
            <FormField id="invoiceId" label={t("invoice")} errors={errors.invoiceId} required>
              {(p) => <Select {...p} name="invoiceId" defaultValue={invoices[0]?.id}>{invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</Select>}
            </FormField>
            <FormField id="method" label={t("method")} errors={errors.method} required>
              {(p) => <Select {...p} name="method" defaultValue="TRANSFER"><option value="TRANSFER">{t("method_TRANSFER")}</option><option value="CHEQUE">{t("method_CHEQUE")}</option></Select>}
            </FormField>
            <FormField id="reference" label={t("reference")} help={t("referenceHelp")} errors={errors.reference} required>{(p) => <Input {...p} name="reference" dir="ltr" />}</FormField>
            <FormField id="paidOn" label={t("paidOn")} errors={errors.paidOn} required>{(p) => <Input {...p} name="paidOn" type="date" max={today} defaultValue={today} dir="ltr" />}</FormField>
            <FormField id="amount" label={t("amountMad")} errors={errors.amount} required>{(p) => <Input {...p} name="amount" inputMode="decimal" dir="ltr" defaultValue={invoices[0]?.amount} />}</FormField>
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}
