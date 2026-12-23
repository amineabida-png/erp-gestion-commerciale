"use client";

import { useTranslations } from "next-intl";
import { reverseManualEntryAction } from "@/modules/accounting/actions";
import { ConfirmAction } from "@/components/ui/confirm-action";

/** Contre-passation d'une écriture saisie (une écriture ne se modifie ni ne se supprime). */
export function ReverseEntryButton({ id, number }: { id: string; number: string }) {
  const t = useTranslations("accounting");
  return (
    <ConfirmAction
      label={t("reverse")} confirmLabel={t("reverse")} title={t("reverseTitle")} message={t("reverseConfirm", { number })}
      action={reverseManualEntryAction} payload={{ id }} successMessage={t("reversed")} variant="ghost" size="sm"
    />
  );
}
