"use client";

import { PaymentTermField } from "@/components/payment-terms/term-field";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { createCustomerAction, updateCustomerAction } from "@/modules/crm/customers/actions";
import type { CustomerDetail } from "@/modules/crm/customers/specs";

type Option = { id: string; name: string };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/** categories: null = the member may not change the category (the field is not sent, the category is kept). */
export function CustomerForm({ mode, customer, salesReps, categories = null, maxTermDays = 120 }: { mode: "create" | "edit"; customer?: CustomerDetail; salesReps: Option[]; categories?: Option[] | null; maxTermDays?: number }) {
  const t = useTranslations("customers");
  const tc = useTranslations("common");
  const router = useRouter();
  const [kind, setKind] = useState<"COMPANY" | "INDIVIDUAL">(customer?.kind ?? "COMPANY");
  const v = (k: keyof CustomerDetail) => {
    const x = customer?.[k];
    return x === null || x === undefined ? "" : String(x);
  };

  return (
    <ActionForm
      action={mode === "create" ? createCustomerAction : updateCustomerAction}
      submitLabel={mode === "create" ? t("createSubmit") : tc("save")}
      successMessage={mode === "create" ? t("created") : tc("saved")}
      transform={(o) => (mode === "edit" ? { ...o, id: customer!.id } : o)}
      onSuccess={(data) => router.push(`/customers/${mode === "edit" ? customer!.id : (data as { id: string }).id}`)}
      className="space-y-6"
    >
      {(errors) => (
        <>
          <Section title={t("sectionIdentity")}>
            <FormField id="kind" label={t("kind")} errors={errors.kind} required>
              {(p) => (
                <Select {...p} name="kind" value={kind} onChange={(e) => setKind(e.target.value as "COMPANY" | "INDIVIDUAL")}>
                  <option value="COMPANY">{t("kind_COMPANY")}</option>
                  <option value="INDIVIDUAL">{t("kind_INDIVIDUAL")}</option>
                </Select>
              )}
            </FormField>
            {mode === "create" ? (
              <FormField id="code" label={t("code")} help={t("codeHelp")} errors={errors.code}>
                {(p) => <Input {...p} name="code" dir="ltr" autoComplete="off" />}
              </FormField>
            ) : (
              <FormField id="code" label={t("code")}>
                {(p) => <Input {...p} value={customer!.code} dir="ltr" readOnly disabled />}
              </FormField>
            )}
            <FormField id="name" label={t("name")} errors={errors.name} required>
              {(p) => <Input {...p} name="name" defaultValue={v("name")} autoComplete="organization" />}
            </FormField>
            <FormField id="tradeName" label={t("tradeName")} errors={errors.tradeName}>
              {(p) => <Input {...p} name="tradeName" defaultValue={v("tradeName")} />}
            </FormField>
          </Section>

          <Section title={t("sectionLegal")}>
            <FormField id="ice" label={t("ice")} help={t("iceHelp")} errors={errors.ice} required={kind === "COMPANY"}>
              {(p) => <Input {...p} name="ice" defaultValue={v("ice")} dir="ltr" inputMode="numeric" autoComplete="off" />}
            </FormField>
            <FormField id="ifNumber" label={t("ifNumber")} errors={errors.ifNumber}>
              {(p) => <Input {...p} name="ifNumber" defaultValue={v("ifNumber")} dir="ltr" inputMode="numeric" />}
            </FormField>
            <FormField id="rcNumber" label={t("rcNumber")} errors={errors.rcNumber}>
              {(p) => <Input {...p} name="rcNumber" defaultValue={v("rcNumber")} dir="ltr" inputMode="numeric" />}
            </FormField>
            <FormField id="rcCity" label={t("rcCity")} errors={errors.rcCity}>
              {(p) => <Input {...p} name="rcCity" defaultValue={v("rcCity")} />}
            </FormField>
          </Section>

          <Section title={t("sectionContact")}>
            <FormField id="phone" label={t("phone")} errors={errors.phone}>
              {(p) => <Input {...p} name="phone" type="tel" defaultValue={v("phone")} dir="ltr" autoComplete="tel" />}
            </FormField>
            <FormField id="email" label={t("email")} errors={errors.email}>
              {(p) => <Input {...p} name="email" type="email" defaultValue={v("email")} dir="ltr" autoComplete="email" />}
            </FormField>
            <FormField id="billingAddress" label={t("billingAddress")} errors={errors.billingAddress}>
              {(p) => <Input {...p} name="billingAddress" defaultValue={v("billingAddress")} />}
            </FormField>
            <FormField id="billingCity" label={t("billingCity")} errors={errors.billingCity}>
              {(p) => <Input {...p} name="billingCity" defaultValue={v("billingCity")} />}
            </FormField>
            <FormField id="deliveryAddress" label={t("deliveryAddress")} errors={errors.deliveryAddress}>
              {(p) => <Input {...p} name="deliveryAddress" defaultValue={v("deliveryAddress")} />}
            </FormField>
            <FormField id="deliveryCity" label={t("deliveryCity")} errors={errors.deliveryCity}>
              {(p) => <Input {...p} name="deliveryCity" defaultValue={v("deliveryCity")} />}
            </FormField>
          </Section>

          <Section title={t("sectionTerms")}>
            <PaymentTermField errors={errors} initialDays={customer?.paymentTermDays ?? 0} current={customer ? { days: customer.term.days, mode: customer.term.mode } : undefined} maxDays={maxTermDays} periodic={customer?.periodicBilling ?? false} />
            <div className="text-sm sm:col-span-2">
              <label className="flex items-start gap-2">
                <input type="checkbox" name="isPublicEntity" defaultChecked={customer?.isPublicEntity ?? false} aria-describedby="isPublicEntity-help" className="mt-0.5" />
                <span className="font-medium">{t("isPublicEntity")}</span>
              </label>
              <p id="isPublicEntity-help" className="ms-6 text-muted">{t("isPublicEntityHelp")}</p>
            </div>
            <FormField id="creditLimitMad" label={t("creditLimitMad")} help={t("creditLimitHelp")} errors={errors.creditLimitMad}>
              {(p) => <Input {...p} name="creditLimitMad" defaultValue={v("creditLimitMad")} dir="ltr" inputMode="decimal" />}
            </FormField>
            <FormField id="salesRepId" label={t("salesRep")} errors={errors.salesRepId}>
              {(p) => (
                <Select {...p} name="salesRepId" defaultValue={v("salesRepId")}>
                  <option value="">{t("noSalesRep")}</option>
                  {salesReps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  {/* A sales rep disabled since stays selected, so saving the form does not silently drop them. */}
                  {customer?.salesRepId && !salesReps.some((r) => r.id === customer.salesRepId) ? (
                    <option value={customer.salesRepId}>{`${customer.salesRepName ?? ""} (${t("salesRepDisabled")})`}</option>
                  ) : null}
                </Select>
              )}
            </FormField>
            {categories ? (
              <FormField id="categoryId" label={t("category")} help={t("categoryHelp")} errors={errors.categoryId}>
                {(p) => (
                  <Select {...p} name="categoryId" defaultValue={customer?.categoryId ?? ""}>
                    <option value="">{t("noCategory")}</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                )}
              </FormField>
            ) : null}
            <div className="sm:col-span-2">
              <FormField id="notes" label={t("notes")} errors={errors.notes}>
                {(p) => <Textarea {...p} name="notes" defaultValue={v("notes")} rows={3} />}
              </FormField>
            </div>
          </Section>
        </>
      )}
    </ActionForm>
  );
}
