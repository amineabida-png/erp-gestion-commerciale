"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { closeFiscalYearAction, createFiscalYearAction, reopenFiscalYearAction } from "@/modules/settings/fiscal-years/actions";

export function FiscalYearDialog() {
  const t = useTranslations("fiscalYears");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("new")} trigger={<Button><Plus className="h-4 w-4" aria-hidden />{t("new")}</Button>}>
      <ActionForm action={createFiscalYearAction} submitLabel={tc("create")} successMessage={t("created")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="code" label={t("code")} errors={errors.code} required>{(p) => <Input {...p} name="code" placeholder="2027" dir="ltr" />}</FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="startDate" label={t("start")} errors={errors.startDate} required>{(p) => <Input {...p} name="startDate" type="date" />}</FormField>
              <FormField id="endDate" label={t("end")} errors={errors.endDate} required>{(p) => <Input {...p} name="endDate" type="date" />}</FormField>
            </div>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function CloseFiscalYearButton({ id, code }: { id: string; code: string }) {
  const t = useTranslations("fiscalYears");
  return <ConfirmAction label={t("close")} title={t("close")} message={t("closeConfirm", { code })} action={closeFiscalYearAction} payload={{ id }} successMessage={t("closedDone")} />;
}

export function ReopenFiscalYearButton({ id, code }: { id: string; code: string }) {
  const t = useTranslations("fiscalYears");
  return <ConfirmAction label={t("reopen")} title={t("reopen")} message={t("reopenConfirm", { code })} action={reopenFiscalYearAction} payload={{ id }} successMessage={t("reopened")} />;
}
