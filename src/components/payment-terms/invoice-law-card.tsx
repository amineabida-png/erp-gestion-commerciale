"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField, Input } from "@/components/ui/form-field";
import { setPurchaseInvoiceDisputeAction, setSalesInvoiceDisputeAction, setServiceVerifiedAction } from "@/modules/payment-terms/actions";

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return <div><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 text-sm" dir="ltr" style={{ textAlign: "start" }}>{value || "—"}</dd></div>;
}

/**
 * Loi 69-21 on a validated invoice: how the due date was set (delivery date, start of the term), the dispute before
 * the court (suspends the fine, art. 78-3) and, for a public establishment, the verification of the service (art. 78-2 al. 3).
 */
export function InvoiceLawCard({ side, invoice, canEdit }: {
  side: "sales" | "purchases";
  invoice: { id: string; date: string; deliveryDate: string | null; termStart: string | null; dueDate: string | null; inDispute: boolean; isPublicEntity?: boolean; serviceVerifiedAt?: string | null };
  canEdit: boolean;
}) {
  const t = useTranslations("paymentTerms");
  const i = invoice;
  const dispute = side === "sales" ? setSalesInvoiceDisputeAction : setPurchaseInvoiceDisputeAction;
  return (
    <Card>
      <CardHeader title={t("invoiceTitle")} description={t("invoiceHelp")} />
      <CardBody className="space-y-4">
        <dl className="grid gap-3 sm:grid-cols-4">
          <Row label={t("deliveryDate")} value={i.deliveryDate} />
          <Row label={t("termStart")} value={i.termStart} />
          <Row label={t("dueDate")} value={i.dueDate} />
          {i.isPublicEntity ? <Row label={t("serviceVerifiedAt")} value={i.serviceVerifiedAt} /> : null}
        </dl>
        {i.termStart && i.termStart !== i.date ? <p className="text-sm text-muted">{t("termStartMoved")}</p> : null}
        {i.isPublicEntity && !i.serviceVerifiedAt ? <p className="text-sm text-warning">{t("serviceVerifiedPending")}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          {i.inDispute ? <Badge tone="warning">{t("inDispute")}</Badge> : null}
          {canEdit ? (
            <ActionForm action={dispute} submitLabel={i.inDispute ? t("disputeOff") : t("disputeOn")} successMessage={t("saved")} submitVariant="secondary"
              transform={() => ({ id: i.id, inDispute: !i.inDispute })}>
              {() => null}
            </ActionForm>
          ) : null}
        </div>
        <p className="text-xs text-muted">{t("disputeHelp")}</p>
        {side === "sales" && i.isPublicEntity && canEdit ? (
          <ActionForm action={setServiceVerifiedAction} submitLabel={t("serviceVerifiedSave")} successMessage={t("saved")} submitVariant="secondary"
            transform={(o) => ({ id: i.id, serviceVerifiedAt: o.serviceVerifiedAt })}>
            {(errors) => (
              <FormField id="serviceVerifiedAt" label={t("serviceVerifiedAt")} help={t("serviceVerifiedHelp")} errors={errors.serviceVerifiedAt}>
                {(p) => <Input {...p} name="serviceVerifiedAt" type="date" defaultValue={i.serviceVerifiedAt ?? ""} dir="ltr" />}
              </FormField>
            )}
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}
