"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { updatePlatformSettingsAction } from "@/platform/admin/actions";

type Values = Partial<Record<string, string | null>>;

const FIELDS: { name: string; required?: boolean; ltr?: boolean; type?: string; help?: boolean }[] = [
  { name: "legalName", required: true },
  { name: "ice", required: true, ltr: true },
  { name: "taxId", required: true, ltr: true },
  { name: "rc", required: true, ltr: true },
  { name: "rcCity", required: true },
  { name: "tp", ltr: true },
  { name: "address", required: true },
  { name: "city", required: true },
  { name: "email", ltr: true, type: "email" },
  { name: "phone", ltr: true, type: "tel" },
  { name: "bankName", required: true },
  { name: "rib", required: true, ltr: true, help: true },
  { name: "invoiceDueDays", required: true, type: "number", help: true },
  { name: "graceDays", required: true, type: "number", help: true },
];

export function PlatformSettingsForm({ initial }: { initial: Values | null }) {
  const t = useTranslations("platformSettings");
  const defaults: Values = initial ?? { invoiceDueDays: "15", graceDays: "7" };
  return (
    <ActionForm action={updatePlatformSettingsAction} submitLabel={t("save")} successMessage={t("saved")}>
      {(errors) => (
        <div className="grid gap-4 md:grid-cols-2">
          {FIELDS.map((f) => (
            <FormField key={f.name} id={f.name} label={t(f.name)} help={f.help ? t(`${f.name}Help`) : undefined} errors={errors[f.name]} required={f.required}>
              {(p) => <Input {...p} name={f.name} type={f.type ?? "text"} dir={f.ltr ? "ltr" : undefined} defaultValue={defaults[f.name] ?? ""} />}
            </FormField>
          ))}
        </div>
      )}
    </ActionForm>
  );
}
