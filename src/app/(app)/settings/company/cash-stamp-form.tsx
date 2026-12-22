"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField, Select } from "@/components/ui/form-field";
import { updateCashStampSettingAction } from "@/modules/settings/company/actions";

const OPTIONS = ["NON_TRADER", "NOT_RNR", "FUEL_RETAIL", "TOBACCO_RETAIL"] as const;

export function CashStampForm({ exemption, canEdit }: { exemption: string | null; canEdit: boolean }) {
  const t = useTranslations("company");
  return (
    <Card>
      <CardHeader title={t("cashStampTitle")} description={t("cashStampDescription")} />
      <CardBody>
        {!canEdit ? (
          <dl className="text-sm"><dt className="text-muted">{t("cashStampLabel")}</dt><dd className="font-medium">{exemption ? t(`cashStamp_${exemption}`) : t("cashStampNone")}</dd></dl>
        ) : (
        <ActionForm action={updateCashStampSettingAction} submitLabel={t("cashStampSave")} successMessage={t("saved")}>
          {(errors) => (
            <FormField id="exemption" label={t("cashStampLabel")} errors={errors.exemption}>
              {(p) => (
                <Select {...p} name="exemption" defaultValue={exemption ?? ""}>
                  <option value="">{t("cashStampNone")}</option>
                  {OPTIONS.map((o) => <option key={o} value={o}>{t(`cashStamp_${o}`)}</option>)}
                </Select>
              )}
            </FormField>
          )}
        </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}
