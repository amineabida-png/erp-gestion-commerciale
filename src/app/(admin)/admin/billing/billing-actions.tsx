"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { cancelInvoiceAction, decidePaymentAction, issueDueInvoicesAction, recordPaymentAction } from "@/platform/admin/actions";

export function IssueDueButton() {
  const t = useTranslations("billing");
  const te = useTranslations();
  const [pending, setPending] = useState(false);
  return (
    <Button
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          const r = await issueDueInvoicesAction();
          if (r.ok) toast.success(t("issuedResult", { issued: r.data.issued, free: r.data.free, errors: r.data.errors }));
          else toast.error(te(r.error.messageKey));
        } catch {
          toast.error(te("errors.generic"));
        } finally {
          setPending(false);
        }
      }}
    >
      {pending ? t("issuing") : t("issueDue")}
    </Button>
  );
}

export function ValidatePaymentButton({ paymentId, label }: { paymentId: string; label: string }) {
  const t = useTranslations("billing");
  return (
    <ConfirmAction label={t("validate")} title={t("validateTitle")} message={t("validateText", { label })} confirmLabel={t("validate")} variant="primary"
      action={decidePaymentAction} payload={{ paymentId, decision: "VALIDATE" }} successMessage={t("validated")} />
  );
}

function FormDialog({ label, title, variant = "secondary", children }: { label: string; title: string; variant?: "secondary" | "danger"; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen} title={title} trigger={<Button size="sm" variant={variant}>{label}</Button>}>{children(() => setOpen(false))}</Dialog>;
}

export function RejectPaymentButton({ paymentId }: { paymentId: string }) {
  const t = useTranslations("billing");
  return (
    <FormDialog label={t("reject")} title={t("rejectTitle")} variant="danger">
      {(close) => (
        <ActionForm action={decidePaymentAction} submitLabel={t("reject")} submitVariant="danger" successMessage={t("rejected")} onSuccess={close} transform={(o) => ({ ...o, paymentId, decision: "REJECT" })}>
          {(errors) => <FormField id="reason" label={t("reason")} help={t("rejectHelp")} errors={errors.reason} required>{(p) => <Textarea {...p} name="reason" rows={3} />}</FormField>}
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function RecordPaymentButton({ invoiceId, amount }: { invoiceId: string; amount: string }) {
  const t = useTranslations("billing");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <FormDialog label={t("record")} title={t("recordTitle")}>
      {(close) => (
        <ActionForm action={recordPaymentAction} submitLabel={t("record")} successMessage={t("recorded")} onSuccess={close} transform={(o) => ({ ...o, invoiceId })}>
          {(errors) => (
            <div className="grid gap-4">
              <FormField id="method" label={t("method")} errors={errors.method} required>
                {(p) => <Select {...p} name="method" defaultValue="TRANSFER"><option value="TRANSFER">{t("method_TRANSFER")}</option><option value="CHEQUE">{t("method_CHEQUE")}</option></Select>}
              </FormField>
              <FormField id="reference" label={t("reference")} errors={errors.reference} required>{(p) => <Input {...p} name="reference" dir="ltr" />}</FormField>
              <FormField id="paidOn" label={t("paidOn")} errors={errors.paidOn} required>{(p) => <Input {...p} name="paidOn" type="date" max={today} defaultValue={today} dir="ltr" />}</FormField>
              <FormField id="amount" label={t("amount")} errors={errors.amount} required>{(p) => <Input {...p} name="amount" inputMode="decimal" dir="ltr" defaultValue={amount} />}</FormField>
            </div>
          )}
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function CancelInvoiceButton({ invoiceId }: { invoiceId: string }) {
  const t = useTranslations("billing");
  return (
    <FormDialog label={t("cancel")} title={t("cancelTitle")} variant="danger">
      {(close) => (
        <ActionForm action={cancelInvoiceAction} submitLabel={t("cancel")} submitVariant="danger" successMessage={t("cancelled")} onSuccess={close} transform={(o) => ({ ...o, invoiceId })}>
          {(errors) => (
            <>
              <p className="text-sm text-muted">{t("cancelHelp")}</p>
              <FormField id="reason" label={t("reason")} errors={errors.reason} required>{(p) => <Textarea {...p} name="reason" rows={3} />}</FormField>
            </>
          )}
        </ActionForm>
      )}
    </FormDialog>
  );
}
