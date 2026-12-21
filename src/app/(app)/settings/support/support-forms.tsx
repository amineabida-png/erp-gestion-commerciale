"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { grantSupportAccessAction, revokeSupportAccessAction } from "@/platform/support/actions";

export function GrantSupportForm({ defaultHours, maxHours }: { defaultHours: number; maxHours: number }) {
  const t = useTranslations("support");
  return (
    <ActionForm action={grantSupportAccessAction} submitLabel={t("grant")} successMessage={t("granted")}>
      {(errors) => (
        <FormField id="hours" label={t("hours")} help={t("hoursHelp", { max: maxHours })} errors={errors.hours} required>
          {(p) => <Input {...p} name="hours" type="number" min={1} max={maxHours} defaultValue={defaultHours} dir="ltr" />}
        </FormField>
      )}
    </ActionForm>
  );
}

export function RevokeGrantButton({ id }: { id: string }) {
  const t = useTranslations("support");
  return <ConfirmAction label={t("revoke")} title={t("revoke")} message={t("revokeConfirm")} action={revokeSupportAccessAction} payload={{ id }} successMessage={t("revoked")} variant="danger" />;
}
