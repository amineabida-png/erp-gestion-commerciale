"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Target, BadgeCheck } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { markCommissionPaidAction, saveCommissionRuleAction, setSalesTargetAction } from "@/modules/sales/commission-actions";

type Option = { id: string; name: string };

export function RuleForm({ reps, categories }: { reps: Option[]; categories: Option[] }) {
  const t = useTranslations("commissions");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("newRule")} description={t("ruleHelp")} trigger={<Button size="sm"><Plus className="h-4 w-4" aria-hidden />{t("newRule")}</Button>}>
      <ActionForm action={saveCommissionRuleAction} submitLabel={t("save")} successMessage={t("ruleSaved")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="membershipId" label={t("rep")} help={t("repAllHelp")} errors={errors.membershipId}>
              {(p) => <Select {...p} name="membershipId" defaultValue=""><option value="">{t("allReps")}</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
            </FormField>
            <FormField id="categoryId" label={t("category")} help={t("categoryAllHelp")} errors={errors.categoryId}>
              {(p) => <Select {...p} name="categoryId" defaultValue=""><option value="">{t("allCategories")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
            </FormField>
            <FormField id="ratePercent" label={t("rate")} errors={errors.ratePercent} required>{(p) => <Input {...p} name="ratePercent" inputMode="decimal" dir="ltr" />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function TargetForm({ reps, month }: { reps: Option[]; month: string }) {
  const t = useTranslations("commissions");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("setTarget")} description={t("targetHelp")} trigger={<Button size="sm" variant="secondary"><Target className="h-4 w-4" aria-hidden />{t("setTarget")}</Button>}>
      <ActionForm action={setSalesTargetAction} submitLabel={t("save")} successMessage={t("targetSaved")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="membershipId" label={t("rep")} errors={errors.membershipId} required>
              {(p) => <Select {...p} name="membershipId" defaultValue=""><option value="" disabled>{t("chooseRep")}</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
            </FormField>
            <FormField id="month" label={t("month")} errors={errors.month} required>{(p) => <Input {...p} name="month" type="month" defaultValue={month} dir="ltr" />}</FormField>
            <FormField id="amountHt" label={t("targetHt")} errors={errors.amountHt} required>{(p) => <Input {...p} name="amountHt" inputMode="decimal" dir="ltr" />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function MarkPaid({ membershipId, name, month, amount }: { membershipId: string; name: string; month: string; amount: string }) {
  const t = useTranslations("commissions");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("markPaid")} description={t("markPaidHelp", { name, amount })} trigger={<Button size="sm" variant="secondary"><BadgeCheck className="h-4 w-4" aria-hidden />{t("markPaid")}</Button>}>
      <ActionForm action={markCommissionPaidAction} submitLabel={t("markPaid")} successMessage={t("paidSaved")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <input type="hidden" name="membershipId" value={membershipId} />
            <input type="hidden" name="month" value={month} />
            <FormField id="reference" label={t("payReference")} help={t("payReferenceHelp")} errors={errors.reference}>{(p) => <Input {...p} name="reference" maxLength={100} dir="ltr" />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
