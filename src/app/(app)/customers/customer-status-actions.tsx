"use client";

import { useTranslations } from "next-intl";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { archiveCustomerAction, restoreCustomerAction } from "@/modules/crm/customers/actions";

export function CustomerStatusAction({ id, active }: { id: string; active: boolean }) {
  const t = useTranslations("customers");
  const tc = useTranslations("common");
  return active ? (
    <ConfirmAction label={tc("archive")} title={t("archiveTitle")} message={t("archiveMessage")} confirmLabel={tc("archive")}
      action={archiveCustomerAction} payload={{ id }} successMessage={t("archivedToast")} />
  ) : (
    <ConfirmAction label={t("restore")} title={t("restoreTitle")} message={t("restoreMessage")} confirmLabel={t("restore")}
      action={restoreCustomerAction} payload={{ id }} successMessage={t("restored")} />
  );
}
