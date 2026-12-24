"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, KeyRound } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input } from "@/components/ui/form-field";
import { createApiKeyAction } from "@/modules/api/actions";
import { toast } from "@/components/ui/toast";

export function CreateKey({ scopes }: { scopes: readonly string[] }) {
  const t = useTranslations("apiKeys");
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const close = (v: boolean) => { setOpen(v); if (!v) setKey(null); };
  return (
    <Dialog open={open} onOpenChange={close} title={key ? t("createdTitle") : t("create")} description={key ? t("createdHelp") : t("createHelp")}
      trigger={<Button size="sm"><KeyRound className="h-4 w-4" aria-hidden />{t("create")}</Button>}>
      {key ? (
        <div className="space-y-3">
          <code className="block break-all rounded-md border border-border bg-surface-2 p-3 text-sm" dir="ltr">{key}</code>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard.writeText(key).then(() => toast.success(t("copied"))); }}><Copy className="h-4 w-4" aria-hidden />{t("copy")}</Button>
            <Button size="sm" onClick={() => close(false)}>{t("doneSaved")}</Button>
          </div>
        </div>
      ) : (
        <ActionForm action={createApiKeyAction} arrays={["scopes"]} submitLabel={t("generate")} successMessage={t("created")} onSuccess={(d) => setKey((d as { key: string }).key)}>
          {(errors) => (
            <>
              <FormField id="name" label={t("name")} help={t("nameHelp")} errors={errors.name} required>{(p) => <Input {...p} name="name" maxLength={80} />}</FormField>
              <fieldset className="space-y-1.5 text-sm">
                <legend className="mb-1 font-medium">{t("scopes")}</legend>
                {scopes.map((s) => <label key={s} className="flex items-center gap-2"><input type="checkbox" name="scopes" value={s} />{t(`scope_${s}`)}</label>)}
                {errors.scopes ? <p role="alert" className="text-danger">{errors.scopes.join(" ")}</p> : null}
              </fieldset>
            </>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}
