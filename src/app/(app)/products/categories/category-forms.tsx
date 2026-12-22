"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { archiveCategoryAction, createCategoryAction, restoreCategoryAction, updateCategoryAction } from "@/modules/catalog/categories/actions";

export function CategoryDialog({ category }: { category?: { id: string; name: string } }) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open} onOpenChange={setOpen}
      title={category ? `${t("editTitle")} — ${category.name}` : t("new")}
      trigger={category ? <Button variant="secondary" size="sm">{tc("edit")}</Button> : <Button><Plus className="h-4 w-4" aria-hidden />{t("new")}</Button>}
    >
      <ActionForm
        action={category ? updateCategoryAction : createCategoryAction}
        submitLabel={category ? tc("save") : tc("create")}
        successMessage={category ? tc("saved") : t("created")}
        transform={(o) => (category ? { ...o, id: category.id } : o)}
        onSuccess={() => setOpen(false)}
      >
        {(errors) => (
          <>
            {!category ? (
              <FormField id="category-code" label={t("code")} help={t("codeHelp")} errors={errors.code} required>
                {(p) => <Input {...p} name="code" dir="ltr" autoComplete="off" />}
              </FormField>
            ) : null}
            <FormField id="category-name" label={t("name")} errors={errors.name} required>
              {(p) => <Input {...p} name="name" defaultValue={category?.name} />}
            </FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function CategoryStatusAction({ id, active }: { id: string; active: boolean }) {
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  return active ? (
    <ConfirmAction label={tc("archive")} title={t("archiveTitle")} message={t("archiveMessage")} confirmLabel={tc("archive")}
      action={archiveCategoryAction} payload={{ id }} successMessage={t("archivedToast")} />
  ) : (
    <ConfirmAction label={t("restore")} title={t("restoreTitle")} message={t("restoreMessage")} confirmLabel={t("restore")}
      action={restoreCategoryAction} payload={{ id }} successMessage={t("restored")} />
  );
}
