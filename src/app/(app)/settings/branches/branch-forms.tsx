"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { archiveBranchAction, createBranchAction, updateBranchAction } from "@/modules/settings/branches/actions";

type Branch = { id: string; code: string; name: string; city: string; address: string };

export function BranchDialog({ mode, branch }: { mode: "create" | "edit"; branch?: Branch }) {
  const t = useTranslations("branches");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={mode === "create" ? t("new") : `${tc("edit")} — ${branch?.name}`}
      trigger={mode === "create" ? <Button><Plus className="h-4 w-4" aria-hidden />{t("new")}</Button> : <Button variant="secondary" size="sm">{tc("edit")}</Button>}
    >
      <ActionForm
        action={mode === "create" ? createBranchAction : updateBranchAction}
        submitLabel={mode === "create" ? tc("create") : tc("save")}
        successMessage={mode === "create" ? t("created") : tc("saved")}
        transform={(o) => (mode === "edit" ? { ...o, id: branch!.id } : o)}
        onSuccess={() => setOpen(false)}
      >
        {(errors) => (
          <>
            {mode === "create" ? (
              <FormField id="code" label={t("code")} help={t("codeHelp")} errors={errors.code} required>
                {(p) => <Input {...p} name="code" dir="ltr" autoComplete="off" />}
              </FormField>
            ) : null}
            <FormField id="name" label={t("name")} errors={errors.name} required>
              {(p) => <Input {...p} name="name" defaultValue={branch?.name} />}
            </FormField>
            <FormField id="city" label={t("city")} errors={errors.city}>
              {(p) => <Input {...p} name="city" defaultValue={branch?.city} />}
            </FormField>
            <FormField id="address" label={t("address")} errors={errors.address}>
              {(p) => <Input {...p} name="address" defaultValue={branch?.address} />}
            </FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function ArchiveBranchButton({ id, name }: { id: string; name: string }) {
  const t = useTranslations("branches");
  const tc = useTranslations("common");
  return (
    <ConfirmAction
      label={tc("archive")} title={tc("archive")} message={t("archiveConfirm", { name })}
      action={archiveBranchAction} payload={{ id }} successMessage={t("archivedDone")}
    />
  );
}
