"use client";

import { useTranslations } from "next-intl";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { archiveProductAction, restoreProductAction } from "@/modules/catalog/products/actions";

export function ProductStatusAction({ id, active }: { id: string; active: boolean }) {
  const t = useTranslations("products");
  const tc = useTranslations("common");
  return active ? (
    <ConfirmAction label={tc("archive")} title={t("archiveTitle")} message={t("archiveMessage")} confirmLabel={tc("archive")}
      action={archiveProductAction} payload={{ id }} successMessage={t("archivedToast")} />
  ) : (
    <ConfirmAction label={t("restore")} title={t("restoreTitle")} message={t("restoreMessage")} confirmLabel={t("restore")}
      action={restoreProductAction} payload={{ id }} successMessage={t("restored")} />
  );
}
