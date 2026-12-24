"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BellRing } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Select } from "@/components/ui/form-field";
import { recordDunningAction } from "@/modules/dunning/actions";

export function DunningForm({ customerId, name, nextLevel, locale }: { customerId: string; name: string; nextLevel: number; locale: string }) {
  const t = useTranslations("dunning");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("send")} description={t("sendHelp", { name })} trigger={<Button size="sm" variant="secondary"><BellRing className="h-4 w-4" aria-hidden />{t("send")}</Button>}>
      <ActionForm action={recordDunningAction} submitLabel={t("create")} successMessage={t("created")}
        onSuccess={(data) => { setOpen(false); router.push(`/sales/dunning/${(data as { id: string }).id}`); }}>
        {(errors) => (
          <>
            <input type="hidden" name="customerId" value={customerId} />
            <FormField id="level" label={t("level")} errors={errors.level}>
              {(p) => <Select {...p} name="level" defaultValue={String(nextLevel)}>{[1, 2, 3].map((l) => <option key={l} value={l}>{t(`level_${l}`)}</option>)}</Select>}
            </FormField>
            <FormField id="language" label={t("language")} help={t("languageHelp")} errors={errors.language}>
              {(p) => <Select {...p} name="language" defaultValue={locale}><option value="fr">Français</option><option value="ar">العربية</option><option value="en">English</option></Select>}
            </FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
