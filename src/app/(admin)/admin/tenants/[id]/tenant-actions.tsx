"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { changeTenantPlanAction, extendTrialAction, setTenantActiveAction } from "@/platform/admin/actions";

function ActionDialog({ label, title, children }: { label: string; title: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} trigger={<Button size="sm" variant="secondary">{label}</Button>}>
      {children(() => setOpen(false))}
    </Dialog>
  );
}

export function TenantActions({ tenantId, currentPlan, plans, isTrial, isActive }: {
  tenantId: string; currentPlan: string; plans: { code: string; label: string }[]; isTrial: boolean; isActive: boolean;
}) {
  const t = useTranslations("tenants");
  return (
    <div className="flex flex-wrap gap-2">
      <ActionDialog label={t("changePlan")} title={t("changePlan")}>
        {(close) => (
          <ActionForm action={changeTenantPlanAction} submitLabel={t("changePlan")} successMessage={t("planChanged")} onSuccess={close} transform={(o) => ({ ...o, tenantId })}>
            {(errors) => (
              <FormField id="planCode" label={t("newPlan")} help={t("changePlanHelp")} errors={errors.planCode} required>
                {(p) => (
                  <Select {...p} name="planCode" defaultValue={currentPlan}>
                    {plans.map((pl) => <option key={pl.code} value={pl.code}>{pl.label}</option>)}
                  </Select>
                )}
              </FormField>
            )}
          </ActionForm>
        )}
      </ActionDialog>
      {isTrial ? (
        <ActionDialog label={t("extendTrial")} title={t("extendTrial")}>
          {(close) => (
            <ActionForm action={extendTrialAction} submitLabel={t("extendTrial")} successMessage={t("trialExtended")} onSuccess={close} transform={(o) => ({ ...o, tenantId })}>
              {(errors) => (
                <FormField id="days" label={t("days")} help={t("daysHelp")} errors={errors.days} required>
                  {(p) => <Input {...p} name="days" type="number" min={1} max={90} defaultValue="15" dir="ltr" />}
                </FormField>
              )}
            </ActionForm>
          )}
        </ActionDialog>
      ) : null}
      {isActive ? (
        <ActionDialog label={t("deactivate")} title={t("deactivate")}>
          {(close) => (
            <ActionForm action={setTenantActiveAction} submitLabel={t("deactivate")} submitVariant="danger" successMessage={t("deactivated")} onSuccess={close} transform={(o) => ({ ...o, tenantId, active: "" })}>
              {(errors) => (
                <>
                  <p className="text-sm text-muted">{t("deactivateHelp")}</p>
                  <FormField id="reason" label={t("reason")} errors={errors.reason} required>{(p) => <Textarea {...p} name="reason" rows={3} />}</FormField>
                </>
              )}
            </ActionForm>
          )}
        </ActionDialog>
      ) : (
        <ActionDialog label={t("activate")} title={t("activate")}>
          {(close) => (
            <ActionForm action={setTenantActiveAction} submitLabel={t("activate")} successMessage={t("activated")} onSuccess={close} transform={(o) => ({ ...o, tenantId, active: "true" })}>
              {(errors) => (
                <>
                  <p className="text-sm text-muted">{t("activateHelp")}</p>
                  <FormField id="reason" label={t("reasonOptional")} errors={errors.reason}>{(p) => <Textarea {...p} name="reason" rows={2} />}</FormField>
                </>
              )}
            </ActionForm>
          )}
        </ActionDialog>
      )}
    </div>
  );
}
