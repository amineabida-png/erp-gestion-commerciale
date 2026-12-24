"use client";

import { PaymentTermField } from "@/components/payment-terms/term-field";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Textarea } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { createSupplierAction, setSupplierActiveAction, updateSupplierAction } from "@/modules/purchases/suppliers/actions";
import type { SupplierDetail } from "@/modules/purchases/suppliers/specs";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function SupplierForm({ supplier, maxTermDays = 120 }: { supplier?: SupplierDetail; maxTermDays?: number }) {
  const t = useTranslations("suppliers");
  const tc = useTranslations("common");
  const router = useRouter();
  const v = (k: keyof SupplierDetail) => { const x = supplier?.[k]; return x === null || x === undefined ? "" : String(x); };
  const field = (errors: Record<string, string[] | undefined>, name: keyof SupplierDetail, opts: { ltr?: boolean; numeric?: boolean; required?: boolean; help?: string; type?: string } = {}) => (
    <FormField id={name} label={t(name)} help={opts.help} errors={errors[name]} required={opts.required}>
      {(p) => <Input {...p} name={name} type={opts.type} defaultValue={v(name)} dir={opts.ltr ? "ltr" : undefined} inputMode={opts.numeric ? "numeric" : undefined} />}
    </FormField>
  );
  return (
    <ActionForm
      action={supplier ? updateSupplierAction : createSupplierAction}
      submitLabel={supplier ? tc("save") : t("createSubmit")}
      successMessage={supplier ? tc("saved") : t("created")}
      transform={(o) => (supplier ? { ...o, id: supplier.id } : o)}
      onSuccess={(data) => router.push(`/purchases/suppliers/${supplier ? supplier.id : (data as { id: string }).id}`)}
      className="space-y-6"
    >
      {(errors) => (
        <>
          <Section title={t("sectionIdentity")}>
            {supplier ? <FormField id="code" label={t("code")}>{(p) => <Input {...p} value={supplier.code} dir="ltr" readOnly disabled />}</FormField> : null}
            {field(errors, "name", { required: true })}
            {field(errors, "tradeName")}
            {field(errors, "contactName")}
          </Section>
          <Section title={t("sectionLegal")}>
            {field(errors, "ice", { ltr: true, numeric: true, help: t("iceHelp") })}
            {field(errors, "ifNumber", { ltr: true, numeric: true })}
            {field(errors, "rcNumber", { ltr: true, numeric: true })}
            {field(errors, "rcCity")}
          </Section>
          <Section title={t("sectionContact")}>
            {field(errors, "phone", { ltr: true, type: "tel" })}
            {field(errors, "email", { ltr: true, type: "email" })}
            {field(errors, "address")}
            {field(errors, "city")}
          </Section>
          <Section title={t("sectionPayment")}>
            {field(errors, "bankName")}
            {field(errors, "rib", { ltr: true, numeric: true, help: t("ribHelp") })}
            <div className="sm:col-span-2"><PaymentTermField errors={errors} initialDays={supplier?.paymentTermDays ?? 0} current={supplier ? { days: supplier.term.days, mode: supplier.term.mode } : undefined} maxDays={maxTermDays} periodic={supplier?.periodicBilling ?? false} /></div>
            <div className="sm:col-span-2">
              <FormField id="notes" label={t("notes")} errors={errors.notes}>{(p) => <Textarea {...p} name="notes" defaultValue={v("notes")} rows={3} />}</FormField>
            </div>
          </Section>
        </>
      )}
    </ActionForm>
  );
}

export function SupplierStatusAction({ id, active }: { id: string; active: boolean }) {
  const t = useTranslations("suppliers");
  const tc = useTranslations("common");
  return active ? (
    <ConfirmAction label={tc("archive")} title={t("archiveTitle")} message={t("archiveMessage")} confirmLabel={tc("archive")}
      action={setSupplierActiveAction} payload={{ id, active: false }} successMessage={t("archivedToast")} />
  ) : (
    <ConfirmAction label={t("restore")} title={t("restoreTitle")} message={t("restoreMessage")} confirmLabel={t("restore")}
      action={setSupplierActiveAction} payload={{ id, active: true }} successMessage={t("restored")} />
  );
}
