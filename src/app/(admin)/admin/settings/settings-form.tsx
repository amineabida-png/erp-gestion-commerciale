"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Textarea } from "@/components/ui/form-field";
import { updatePlatformSettingsAction } from "@/platform/admin/actions";

type Values = { paymentInstructions?: string | null; email?: string | null; phone?: string | null };

export function PlatformSettingsForm({ initial }: { initial: Values | null }) {
  const t = useTranslations("platformSettings");
  return (
    <ActionForm action={updatePlatformSettingsAction} submitLabel={t("save")} successMessage={t("saved")}>
      {(errors) => (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <FormField id="paymentInstructions" label={t("paymentInstructions")} help={t("paymentInstructionsHelp")} errors={errors.paymentInstructions}>
              {(p) => <Textarea {...p} name="paymentInstructions" rows={6} maxLength={2000} defaultValue={initial?.paymentInstructions ?? ""} />}
            </FormField>
          </div>
          <FormField id="email" label={t("email")} errors={errors.email}>{(p) => <Input {...p} name="email" type="email" dir="ltr" defaultValue={initial?.email ?? ""} />}</FormField>
          <FormField id="phone" label={t("phone")} errors={errors.phone}>{(p) => <Input {...p} name="phone" type="tel" dir="ltr" defaultValue={initial?.phone ?? ""} />}</FormField>
        </div>
      )}
    </ActionForm>
  );
}
