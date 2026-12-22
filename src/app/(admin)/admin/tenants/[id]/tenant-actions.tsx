"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { changeTenantPlanAction, extendTrialAction, setTenantSuspendedAction } from "@/platform/admin/actions";

function ActionDialog({ label, title, children }: { label: string; title: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} trigger={<Button size="sm" variant="secondary">{label}</Button>}>
      {children(() => setOpen(false))}
    </Dialog>
  );
}

export function TenantActions({ tenantId, currentPlan, plans, isTrial, isSuspended }: {
  tenantId: string; currentPlan: string; plans: { code: string; label: string }[]; isTrial: boolean; isSuspended: boolean;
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
      <ActionDialog label={isSuspended ? t("reactivate") : t("suspend")} title={isSuspended ? t("reactivate") : t("suspend")}>
        {(close) => (
          <ActionForm
            action={setTenantSuspendedAction} submitLabel={isSuspended ? t("reactivate") : t("suspend")} submitVariant={isSuspended ? "primary" : "danger"}
            successMessage={isSuspended ? t("reactivated") : t("suspended")} onSuccess={close} transform={(o) => ({ ...o, tenantId, suspended: !isSuspended })}
          >
            {(errors) => (
              <>
                <p className="text-sm text-muted">{isSuspended ? t("reactivateHelp") : t("suspendHelp")}</p>
                <FormField id="reason" label={t("reason")} errors={errors.reason} required>{(p) => <Textarea {...p} name="reason" rows={3} />}</FormField>
              </>
            )}
          </ActionForm>
        )}
      </ActionDialog>
    </div>
  );
}
