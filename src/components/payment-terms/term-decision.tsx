"use client";

import { useTranslations } from "next-intl";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { decideCustomerTermAction } from "@/modules/crm/customers/actions";
import { decideSupplierTermAction } from "@/modules/purchases/suppliers/actions";

export function TermDecision({ target, id }: { target: "customer" | "supplier"; id: string }) {
  const t = useTranslations("paymentTerms");
  const action = target === "customer" ? decideCustomerTermAction : decideSupplierTermAction;
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <ConfirmAction label={t("validate")} title={t("validate")} message={t("validateConfirm")} confirmLabel={t("validate")} variant="primary" action={action} payload={{ id, verdict: "VALIDATED" }} successMessage={t("validated")} />
      <ConfirmAction label={t("reject")} title={t("reject")} message={t("rejectConfirm")} confirmLabel={t("reject")} variant="danger" action={action} payload={{ id, verdict: "REJECTED" }} successMessage={t("rejected")} />
    </div>
  );
}
