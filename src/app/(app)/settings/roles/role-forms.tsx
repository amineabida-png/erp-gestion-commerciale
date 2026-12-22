"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { createRoleAction, deleteRoleAction, updateRolePermissionsAction } from "@/modules/users/roles/actions";

const ACTIONS = ["view", "create", "update", "delete", "validate", "cancel", "export"] as const;

function PermissionMatrix({ grantable, selected }: { grantable: readonly string[]; selected: string[] }) {
  const t = useTranslations("roles");
  const resources = [...new Set(grantable.map((p) => p.slice(0, p.lastIndexOf("."))))];
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-surface">
            <th scope="col" className="px-3 py-2 text-start font-medium">{t("permissions")}</th>
            {ACTIONS.map((a) => <th key={a} scope="col" className="px-2 py-2 text-center text-xs font-medium text-muted">{t(`actions.${a}`)}</th>)}
          </tr>
        </thead>
        <tbody>
          {resources.map((res) => (
            <tr key={res} className="border-t border-border">
              <th scope="row" className="px-3 py-2 text-start font-normal">{t(`resources.${res.replace(".", "_")}`)}</th>
              {ACTIONS.map((a) => {
                const p = `${res}.${a}`;
                return (
                  <td key={a} className="px-2 py-2 text-center">
                    {grantable.includes(p) ? (
                      <input type="checkbox" name="permissions" value={p} defaultChecked={selected.includes(p)} aria-label={`${t(`resources.${res.replace(".", "_")}`)} — ${t(`actions.${a}`)}`} className="h-4 w-4" />
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RoleDialog({ mode, grantable, role }: { mode: "create" | "edit"; grantable: readonly string[]; role?: { id: string; name: string; permissions: string[] } }) {
  const t = useTranslations("roles");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open} onOpenChange={setOpen}
      title={mode === "create" ? t("new") : `${t("editPermissions")} — ${role?.name}`}
      trigger={mode === "create" ? <Button><Plus className="h-4 w-4" aria-hidden />{t("new")}</Button> : <Button variant="secondary" size="sm">{t("editPermissions")}</Button>}
    >
      <ActionForm
        action={mode === "create" ? createRoleAction : updateRolePermissionsAction}
        submitLabel={mode === "create" ? tc("create") : tc("save")}
        successMessage={mode === "create" ? t("created") : tc("saved")}
        arrays={["permissions"]}
        transform={(o) => (mode === "create"
          ? { key: o.key, name: { fr: o.nameFr, ar: o.nameAr, en: o.nameEn }, permissions: o.permissions }
          : { roleId: role!.id, permissions: o.permissions })}
        onSuccess={() => setOpen(false)}
      >
        {(errors) => (
          <>
            {mode === "create" ? (
              <>
                <FormField id="key" label={t("key")} help={t("keyHelp")} errors={errors.key} required>{(p) => <Input {...p} name="key" dir="ltr" autoComplete="off" />}</FormField>
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField id="nameFr" label={t("nameFr")} errors={errors.name} required>{(p) => <Input {...p} name="nameFr" lang="fr" />}</FormField>
                  <FormField id="nameAr" label={t("nameAr")} required>{(p) => <Input {...p} name="nameAr" lang="ar" dir="rtl" />}</FormField>
                  <FormField id="nameEn" label={t("nameEn")} required>{(p) => <Input {...p} name="nameEn" lang="en" />}</FormField>
                </div>
              </>
            ) : null}
            <PermissionMatrix grantable={grantable} selected={role?.permissions ?? []} />
            {errors.permissions ? <p className="text-sm text-danger">{errors.permissions.join(" ")}</p> : null}
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function DeleteRoleButton({ id, name }: { id: string; name: string }) {
  const t = useTranslations("roles");
  const tc = useTranslations("common");
  return <ConfirmAction label={tc("delete")} title={tc("delete")} message={t("deleteConfirm", { name })} action={deleteRoleAction} payload={{ roleId: id }} successMessage={t("deleted")} />;
}
