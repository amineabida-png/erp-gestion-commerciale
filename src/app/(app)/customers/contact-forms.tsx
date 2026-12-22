"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { addContactAction, removeContactAction, updateContactAction } from "@/modules/crm/customers/actions";
import type { CustomerContactView } from "@/modules/crm/customers/specs";

export function ContactDialog({ customerId, contact }: { customerId: string; contact?: CustomerContactView }) {
  const t = useTranslations("customers");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const v = (k: keyof CustomerContactView) => contact?.[k] ?? "";
  return (
    <Dialog
      open={open} onOpenChange={setOpen}
      title={contact ? t("editContact") : t("addContact")}
      trigger={contact
        ? <Button variant="secondary" size="sm">{tc("edit")}</Button>
        : <Button variant="secondary" size="sm"><Plus className="h-4 w-4" aria-hidden />{t("addContact")}</Button>}
    >
      <ActionForm
        action={contact ? updateContactAction : addContactAction}
        submitLabel={contact ? tc("save") : t("add")}
        successMessage={contact ? tc("saved") : t("contactAdded")}
        transform={(o) => (contact ? { ...o, id: contact.id, customerId } : { ...o, customerId })}
        onSuccess={() => setOpen(false)}
      >
        {(errors) => (
          <>
            <FormField id="contact-name" label={t("contactName")} errors={errors.name} required>
              {(p) => <Input {...p} name="name" defaultValue={v("name")} autoComplete="name" />}
            </FormField>
            <FormField id="contact-jobTitle" label={t("jobTitle")} errors={errors.jobTitle}>
              {(p) => <Input {...p} name="jobTitle" defaultValue={v("jobTitle")} />}
            </FormField>
            <FormField id="contact-phone" label={t("phone")} errors={errors.phone}>
              {(p) => <Input {...p} name="phone" type="tel" defaultValue={v("phone")} dir="ltr" autoComplete="tel" />}
            </FormField>
            <FormField id="contact-email" label={t("email")} errors={errors.email}>
              {(p) => <Input {...p} name="email" type="email" defaultValue={v("email")} dir="ltr" autoComplete="email" />}
            </FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function RemoveContactButton({ customerId, contact }: { customerId: string; contact: CustomerContactView }) {
  const t = useTranslations("customers");
  return (
    <ConfirmAction
      label={t("removeContact")} title={t("removeContactTitle")} message={t("removeContactMessage", { name: contact.name })}
      confirmLabel={t("removeContact")} action={removeContactAction} payload={{ id: contact.id, customerId }} successMessage={t("contactRemoved")}
    />
  );
}
