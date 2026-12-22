"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, FormField, Input, Select } from "@/components/ui/form-field";
import { createPlanAction, updatePlanAction } from "@/platform/admin/actions";
import { MODULES } from "@/platform/tenancy/modules";

type Plan = {
  code: string; name: Record<string, string>; price: string; period: string; maxSubscriptions: number | null;
  limits: { maxUsers: number | null; maxBranches: number | null; maxWarehouses: number | null }; modules: string[]; active: boolean;
};
const LIMITS = ["maxUsers", "maxBranches", "maxWarehouses"] as const;

export function PlanDialog({ mode, plan }: { mode: "create" | "edit"; plan?: Plan }) {
  const t = useTranslations("plans");
  const tm = useTranslations("modules.names");
  const [open, setOpen] = useState(false);
  const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  return (
    <Dialog
      open={open} onOpenChange={setOpen} title={mode === "create" ? t("createTitle") : t("editTitle", { code: plan?.code ?? "" })}
      trigger={<Button size={mode === "create" ? "md" : "sm"} variant={mode === "create" ? "primary" : "secondary"}>{mode === "create" ? t("create") : t("edit")}</Button>}
    >
      <ActionForm
        action={mode === "create" ? createPlanAction : updatePlanAction}
        submitLabel={t("save")} successMessage={t("saved")} onSuccess={() => setOpen(false)}
        arrays={["modules"]} booleans={["active"]}
        transform={(o) => ({
          code: mode === "edit" ? plan?.code : o.code,
          name: { fr: o.name_fr, ar: o.name_ar, en: o.name_en },
          priceMad: o.priceMad, period: o.period, maxSubscriptions: o.maxSubscriptions,
          limits: { maxUsers: o.maxUsers, maxBranches: o.maxBranches, maxWarehouses: o.maxWarehouses },
          modules: o.modules, active: o.active,
        })}
      >
        {(errors) => (
          <div className="grid gap-4">
            {mode === "create" ? (
              <FormField id="code" label={t("code")} help={t("codeHelp")} errors={errors.code} required>{(p) => <Input {...p} name="code" dir="ltr" />}</FormField>
            ) : null}
            <div className="grid gap-4 md:grid-cols-3">
              {(["fr", "ar", "en"] as const).map((l) => (
                <FormField key={l} id={`name_${l}`} label={t(`name_${l}`)} errors={errors.name} required>
                  {(p) => <Input {...p} name={`name_${l}`} dir={l === "ar" ? "rtl" : "ltr"} defaultValue={plan?.name[l] ?? ""} />}
                </FormField>
              ))}
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <FormField id="priceMad" label={t("priceHt")} help={t("priceHelp")} errors={errors.priceMad} required>
                {(p) => <Input {...p} name="priceMad" inputMode="decimal" dir="ltr" defaultValue={plan?.price ?? "0.00"} />}
              </FormField>
              <FormField id="period" label={t("period")} errors={errors.period} required>
                {(p) => (
                  <Select {...p} name="period" defaultValue={plan?.period ?? "MONTH"}>
                    {(["MONTH", "YEAR", "LIFETIME"] as const).map((k) => <option key={k} value={k}>{t(`period_${k}`)}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField id="maxSubscriptions" label={t("maxSubscriptions")} help={t("maxSubscriptionsHelp")} errors={errors.maxSubscriptions}>
                {(p) => <Input {...p} name="maxSubscriptions" type="number" min={1} dir="ltr" defaultValue={str(plan?.maxSubscriptions)} />}
              </FormField>
            </div>
            <fieldset className="grid gap-4 md:grid-cols-3">
              <legend className="mb-2 text-sm font-medium">{t("limits")} <span className="font-normal text-muted">— {t("limitsHelp")}</span></legend>
              {LIMITS.map((k) => (
                <FormField key={k} id={k} label={t(k)} errors={errors.limits}>
                  {(p) => <Input {...p} name={k} type="number" min={1} dir="ltr" defaultValue={str(plan?.limits[k])} />}
                </FormField>
              ))}
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t("modules")} <span className="font-normal text-muted">— {t("modulesHelp")}</span></legend>
              <div className="grid gap-2 md:grid-cols-3">
                {MODULES.map((m) => <Checkbox key={m.key} name="modules" value={m.key} label={tm(m.key)} defaultChecked={plan?.modules.includes(m.key) ?? false} />)}
              </div>
              {errors.modules ? <p role="alert" className="mt-1 text-sm text-danger">{errors.modules.map((e) => t(`errors.${e.replace("errors.", "")}`)).join(" ")}</p> : null}
            </fieldset>
            <Checkbox name="active" label={t("activeLabel")} defaultChecked={plan?.active ?? true} />
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}
