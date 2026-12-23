"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, FormField, Input } from "@/components/ui/form-field";
import { createRegisterAction, openSessionAction, updateRegisterAction } from "@/modules/cash/actions";

export function NewRegister() {
  const t = useTranslations("cash");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("newRegister")} trigger={<Button><Plus className="h-4 w-4" aria-hidden />{t("newRegister")}</Button>}>
      <ActionForm action={createRegisterAction} submitLabel={t("create")} successMessage={t("registerCreated")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="code" label={t("code")} help={t("codeHelp")} errors={errors.code} required>{(p) => <Input {...p} name="code" maxLength={10} dir="ltr" />}</FormField>
            <FormField id="name" label={t("name")} errors={errors.name} required>{(p) => <Input {...p} name="name" maxLength={80} />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function RegisterEdit({ id, name, active, offlineAllowed }: { id: string; name: string; active: boolean; offlineAllowed: boolean }) {
  const t = useTranslations("cash");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("editRegister")} trigger={<Button size="sm" variant="ghost">{t("edit")}</Button>}>
      <ActionForm action={updateRegisterAction} submitLabel={t("save")} successMessage={t("saved")} booleans={["active", "offlineAllowed"]} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, id })}>
        {(errors) => (
          <>
            <FormField id="name" label={t("name")} errors={errors.name} required>{(p) => <Input {...p} name="name" defaultValue={name} maxLength={80} />}</FormField>
            <Checkbox name="active" defaultChecked={active} label={t("activeLabel")} />
            <Checkbox name="offlineAllowed" defaultChecked={offlineAllowed} label={t("offlineLabel")} />
            <p className="text-sm text-muted">{t("offlineHelp")}</p>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function OpenSession({ registerId, label }: { registerId: string; label: string }) {
  const t = useTranslations("cash");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("openSessionTitle", { code: label })} trigger={<Button size="sm">{t("openSession")}</Button>}>
      <ActionForm action={openSessionAction} submitLabel={t("openSession")} successMessage={t("sessionOpened")} onSuccess={() => setOpen(false)} transform={(o) => ({ ...o, registerId })}>
        {(errors) => (
          <FormField id="openingAmount" label={t("openingAmount")} help={t("openingHelp")} errors={errors.openingAmount} required>
            {(p) => <Input {...p} name="openingAmount" inputMode="decimal" defaultValue="0" dir="ltr" />}
          </FormField>
        )}
      </ActionForm>
    </Dialog>
  );
}
