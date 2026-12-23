"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { cancelTicketAction, invoiceTicketAction } from "@/modules/pos/actions";

export function CancelTicket({ id, number }: { id: string; number: string }) {
  const t = useTranslations("pos");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("cancelTitle", { number })} description={t("cancelText")} trigger={<Button variant="danger">{t("cancelTicket")}</Button>}>
      <ActionForm action={cancelTicketAction} submitLabel={t("cancelTicket")} submitVariant="danger" successMessage={t("cancelled")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, id })}>
        {(errors) => <FormField id="reason" label={t("reason")} errors={errors.reason} required>{(p) => <Input {...p} name="reason" maxLength={200} />}</FormField>}
      </ActionForm>
    </Dialog>
  );
}

export function InvoiceTicket({ id, number, customers }: { id: string; number: string; customers: { id: string; code: string; name: string }[] }) {
  const t = useTranslations("pos");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("invoiceTitle", { number })} description={t("invoiceText")} trigger={<Button variant="secondary">{t("invoiceTicket")}</Button>}>
      <ActionForm action={invoiceTicketAction} submitLabel={t("createInvoice")} successMessage={t("invoiced")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, id })}>
        {(errors) => (
          <FormField id="customerId" label={t("customer")} errors={errors.customerId} required>
            {(p) => (
              <Select {...p} name="customerId" defaultValue="">
                <option value="" disabled>{t("chooseCustomer")}</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
              </Select>
            )}
          </FormField>
        )}
      </ActionForm>
    </Dialog>
  );
}
