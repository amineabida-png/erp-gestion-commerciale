"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField, Input } from "@/components/ui/form-field";
import { updatePaymentLawSettingAction } from "@/modules/payment-terms/actions";
import type { PaymentLawSetting } from "@/modules/payment-terms/settings";

/** Loi 69-21: annual turnover (scope, fine, declaration) and sector decree (agreed term up to 180 days). */
export function PaymentLawForm({ setting, canEdit }: { setting: PaymentLawSetting; canEdit: boolean }) {
  const t = useTranslations("paymentLaw");
  const [sector, setSector] = useState(setting.sectorDecreeRef ?? "");
  const status = setting.bracket === null ? t("statusUnknown") : setting.bracket === "EXEMPT" ? t("statusExempt") : t("statusSubject", { certifier: t(`certifier_${setting.certifier}`) });
  return (
    <Card>
      <CardHeader title={t("title")} description={t("description")} />
      <CardBody className="space-y-3">
        <p className={setting.bracket === null ? "text-sm text-warning" : "text-sm"}>{status}</p>
        <p className="text-xs text-muted">{t("capReminder", { max: setting.maxConventionDays })}</p>
        {!canEdit ? (
          <dl className="space-y-2 text-sm">
            <div><dt className="text-muted">{t("turnover")}</dt><dd className="font-medium" dir="ltr" style={{ textAlign: "start" }}>{setting.annualTurnoverHt ?? "—"}{setting.turnoverYear ? ` (${setting.turnoverYear})` : ""}</dd></div>
            <div><dt className="text-muted">{t("sectorDecree")}</dt><dd className="font-medium">{setting.sectorDecreeRef ? `${setting.sectorDecreeRef} — ${setting.sectorMaxDays} ${t("days")}` : t("noSector")}</dd></div>
          </dl>
        ) : (
          <ActionForm action={updatePaymentLawSettingAction} submitLabel={t("save")} successMessage={t("saved")}>
            {(errors) => (
              <>
                <FormField id="annualTurnoverHt" label={t("turnover")} help={t("turnoverHelp")} errors={errors.annualTurnoverHt}>
                  {(p) => <Input {...p} name="annualTurnoverHt" defaultValue={setting.annualTurnoverHt ?? ""} dir="ltr" inputMode="decimal" />}
                </FormField>
                <FormField id="turnoverYear" label={t("turnoverYear")} errors={errors.turnoverYear}>
                  {(p) => <Input {...p} name="turnoverYear" defaultValue={setting.turnoverYear ? String(setting.turnoverYear) : ""} dir="ltr" inputMode="numeric" />}
                </FormField>
                <FormField id="sectorDecreeRef" label={t("sectorDecree")} help={t("sectorDecreeHelp")} errors={errors.sectorDecreeRef}>
                  {(p) => <Input {...p} name="sectorDecreeRef" value={sector} onChange={(e) => setSector(e.target.value)} />}
                </FormField>
                {sector.trim() ? (
                  <>
                    <FormField id="sectorMaxDays" label={t("sectorMaxDays")} help={t("sectorMaxDaysHelp")} errors={errors.sectorMaxDays}>
                      {(p) => <Input {...p} name="sectorMaxDays" defaultValue={setting.sectorMaxDays ? String(setting.sectorMaxDays) : ""} dir="ltr" inputMode="numeric" />}
                    </FormField>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name="acceptSectorResponsibility" className="mt-0.5" aria-invalid={errors.acceptSectorResponsibility ? true : undefined} />
                      <span>{t("sectorResponsibility")}</span>
                    </label>
                    {errors.acceptSectorResponsibility ? <p role="alert" className="text-sm text-danger">{errors.acceptSectorResponsibility.join(" ")}</p> : null}
                  </>
                ) : null}
              </>
            )}
          </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}
