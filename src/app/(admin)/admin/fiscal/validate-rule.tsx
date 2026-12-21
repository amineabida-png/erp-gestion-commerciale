"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { validateRuleAction } from "@/platform/admin/actions";

export function ValidateRuleDialog({ kind, id }: { kind: "tax" | "stamp" | "mention"; id: string }) {
  const t = useTranslations("admin");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("validateTitle")} description={t("validateHelp")} trigger={<Button size="sm" variant="secondary">{t("validate")}</Button>}>
      <ActionForm action={validateRuleAction} submitLabel={t("validate")} successMessage={t("validated")} transform={(o) => ({ ...o, kind, id })} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="sourceRef" label={t("sourceRef")} help={t("sourceRefHelp")} errors={errors.sourceRef} required>{(p) => <Input {...p} name="sourceRef" />}</FormField>
            <FormField id="sourceUrl" label={t("sourceUrl")} errors={errors.sourceUrl} required>{(p) => <Input {...p} name="sourceUrl" type="url" dir="ltr" placeholder="https://" />}</FormField>
            <FormField id="verifiedBy" label={t("verifiedBy")} help={t("verifiedByHelp")} errors={errors.verifiedBy} required>{(p) => <Input {...p} name="verifiedBy" />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
