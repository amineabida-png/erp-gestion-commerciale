"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Upload } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { removeAttachmentAction, uploadAttachmentAction } from "@/modules/attachments/actions";

export function AttachmentUpload({ target, entityId }: { target: string; entityId: string }) {
  const t = useTranslations("attachments");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("add")} description={t("addHelp")} trigger={<Button size="sm" variant="secondary"><Upload className="h-4 w-4" aria-hidden />{t("add")}</Button>}>
      <ActionForm action={(raw) => uploadAttachmentAction(target, raw)} submitLabel={t("send")} successMessage={t("added")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <input type="hidden" name="entityId" value={entityId} />
            <FormField id="file" label={t("file")} help={t("fileHelp")} errors={errors.file} required>
              {(p) => <input {...p} name="file" type="file" accept="application/pdf,image/png,image/jpeg" className="block w-full text-sm" />}
            </FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function RemoveAttachment({ target, id, name }: { target: string; id: string; name: string }) {
  const t = useTranslations("attachments");
  return <ConfirmAction label={t("remove")} title={t("remove")} message={t("removeConfirm", { name })} confirmLabel={t("remove")} variant="danger" action={(raw) => removeAttachmentAction(target, raw)} payload={{ id }} successMessage={t("removed")} />;
}
