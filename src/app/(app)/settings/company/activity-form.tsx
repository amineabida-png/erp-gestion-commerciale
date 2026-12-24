"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField, Select } from "@/components/ui/form-field";
import { updateActivitySettingAction } from "@/modules/settings/company/actions";
import type { ActivitySetting } from "@/modules/settings/company/activity";

const TYPES = ["SERVICES", "COMMERCE", "INDUSTRY", "CONSTRUCTION", "OTHER"] as const;

export function ActivityForm({ setting, canEdit, canToggleStock }: { setting: ActivitySetting; canEdit: boolean; canToggleStock: boolean }) {
  const t = useTranslations("company");
  return (
    <Card>
      <CardHeader title={t("activityTitle")} description={t("activityDescription")} />
      <CardBody>
        {!canEdit ? (
          <dl className="space-y-2 text-sm">
            <div><dt className="text-muted">{t("activityLabel")}</dt><dd className="font-medium">{setting.activity ? t(`activity_${setting.activity}`) : t("activityNone")}</dd></div>
            <div><dt className="text-muted">{t("stockLabel")}</dt><dd className="font-medium">{setting.withStock ? t("withStock") : t("withoutStock")}</dd></div>
          </dl>
        ) : (
          <ActionForm action={updateActivitySettingAction} submitLabel={t("activitySave")} successMessage={t("saved")}>
            {(errors) => (
              <>
                <FormField id="activity" label={t("activityLabel")} help={t("activityHelp")} errors={errors.activity}>
                  {(p) => (
                    <Select {...p} name="activity" defaultValue={setting.activity ?? ""}>
                      <option value="">{t("activityNone")}</option>
                      {TYPES.map((o) => <option key={o} value={o}>{t(`activity_${o}`)}</option>)}
                    </Select>
                  )}
                </FormField>
                <div className="space-y-1 text-sm">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name="withStock" defaultChecked={setting.withStock} disabled={!canToggleStock || (!setting.stockInPlan && !setting.withStock)} className="mt-0.5" />
                    {/* A disabled checkbox is not sent: keep the current choice. */}
                    {!canToggleStock && setting.withStock ? <input type="hidden" name="withStock" value="on" /> : null}
                    <span><span className="font-medium">{t("stockCheckbox")}</span><br /><span className="text-muted">{t("stockHelp")}</span></span>
                  </label>
                  {!setting.stockInPlan && !setting.withStock ? <p className="text-muted">{t("stockNotInPlan")}</p> : null}
                  {!canToggleStock ? <p className="text-muted">{t("stockNoRight")}</p> : null}
                </div>
              </>
            )}
          </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}
