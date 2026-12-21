"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { archiveWarehouseAction, createWarehouseAction, updateWarehouseAction } from "@/modules/settings/warehouses/actions";

type Option = { id: string; label: string };

export function WarehouseDialog({ mode, branches, warehouse }: { mode: "create" | "edit"; branches: Option[]; warehouse?: { id: string; name: string; branchId: string } }) {
  const t = useTranslations("warehouses");
  const tb = useTranslations("branches");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open} onOpenChange={setOpen}
      title={mode === "create" ? t("new") : `${tc("edit")} — ${warehouse?.name}`}
      trigger={mode === "create" ? <Button><Plus className="h-4 w-4" aria-hidden />{t("new")}</Button> : <Button variant="secondary" size="sm">{tc("edit")}</Button>}
    >
      <ActionForm
        action={mode === "create" ? createWarehouseAction : updateWarehouseAction}
        submitLabel={mode === "create" ? tc("create") : tc("save")}
        successMessage={mode === "create" ? t("created") : tc("saved")}
        transform={(o) => (mode === "edit" ? { ...o, id: warehouse!.id } : o)}
        onSuccess={() => setOpen(false)}
      >
        {(errors) => (
          <>
            {mode === "create" ? (
              <FormField id="code" label={tb("code")} help={tb("codeHelp")} errors={errors.code} required>
                {(p) => <Input {...p} name="code" dir="ltr" autoComplete="off" />}
              </FormField>
            ) : null}
            <FormField id="name" label={tb("name")} errors={errors.name} required>
              {(p) => <Input {...p} name="name" defaultValue={warehouse?.name} />}
            </FormField>
            <FormField id="branchId" label={t("branch")} errors={errors.branchId}>
              {(p) => (
                <Select {...p} name="branchId" defaultValue={warehouse?.branchId ?? ""}>
                  <option value="">{t("noBranch")}</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </Select>
              )}
            </FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function ArchiveWarehouseButton({ id, name }: { id: string; name: string }) {
  const t = useTranslations("warehouses");
  const tc = useTranslations("common");
  return <ConfirmAction label={tc("archive")} title={tc("archive")} message={t("archiveConfirm", { name })} action={archiveWarehouseAction} payload={{ id }} successMessage={t("archivedDone")} />;
}
