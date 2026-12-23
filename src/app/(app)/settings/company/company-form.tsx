"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm, type FieldErrors } from "@/components/ui/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { updateCompanyProfileAction, uploadCompanyLogoAction } from "@/modules/settings/company/actions";
import { LEGAL_FORMS } from "@/modules/settings/company/legal-forms";

const LOGO_MAX_BYTES = 1024 * 1024; // same cap as the server (company/specs.ts)

type Profile = Record<
  "legalName" | "tradeName" | "legalForm" | "ice" | "ifNumber" | "rcNumber" | "rcCity" | "tpNumber" | "cnssNumber" | "capitalMad" | "address" | "city" | "phone" | "email" | "website" | "bankName" | "rib" | "ticketFooter",
  string
>;

export function CompanyForm({ profile, canEdit }: { profile: Profile; canEdit: boolean }) {
  const t = useTranslations("company");
  const tc = useTranslations("common");
  const field = (errors: FieldErrors, name: keyof Profile, opts: { required?: boolean; help?: string; type?: string; dir?: "ltr" } = {}) => (
    <FormField id={name} label={t(name)} errors={errors[name]} required={opts.required} help={opts.help}>
      {(p) => <Input {...p} name={name} type={opts.type ?? "text"} defaultValue={profile[name]} disabled={!canEdit} dir={opts.dir} />}
    </FormField>
  );
  const sections = (errors: FieldErrors) => (
    <>
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-muted">{t("sectionIdentity")}</legend>
        {field(errors, "legalName", { required: true })}
        {field(errors, "tradeName")}
        <FormField id="legalForm" label={t("legalForm")} errors={errors.legalForm}>
          {(p) => (
            <Select {...p} name="legalForm" defaultValue={profile.legalForm} disabled={!canEdit}>
              <option value="">{t("chooseForm")}</option>
              {LEGAL_FORMS.map((f) => <option key={f} value={f}>{t(`legalForms.${f}`)}</option>)}
            </Select>
          )}
        </FormField>
        {field(errors, "capitalMad", { dir: "ltr" })}
      </fieldset>
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-muted">{t("sectionFiscal")}</legend>
        {field(errors, "ice", { required: true, help: t("iceHelp"), dir: "ltr" })}
        {field(errors, "ifNumber", { dir: "ltr" })}
        {field(errors, "rcNumber", { dir: "ltr" })}
        {field(errors, "rcCity")}
        {field(errors, "tpNumber", { dir: "ltr" })}
        {field(errors, "cnssNumber", { dir: "ltr" })}
      </fieldset>
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-muted">{t("sectionContact")}</legend>
        {field(errors, "address")}
        {field(errors, "city", { required: true })}
        {field(errors, "phone", { type: "tel", dir: "ltr" })}
        {field(errors, "email", { type: "email", dir: "ltr" })}
        {field(errors, "website", { type: "url", dir: "ltr" })}
      </fieldset>
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-muted">{t("sectionBank")}</legend>
        {field(errors, "bankName")}
        {field(errors, "rib", { help: t("ribHelp"), dir: "ltr" })}
        <div className="md:col-span-2">{field(errors, "ticketFooter", { help: t("ticketFooterHelp") })}</div>
      </fieldset>
    </>
  );
  return (
    <Card>
      <CardBody className="space-y-6">
        {!canEdit ? <p className="rounded-md bg-info-subtle px-3 py-2 text-sm text-info">{tc("readOnly")}</p> : null}
        {canEdit ? (
          <ActionForm action={updateCompanyProfileAction} submitLabel={tc("save")} successMessage={tc("saved")} className="space-y-6">
            {sections}
          </ActionForm>
        ) : (
          <div className="space-y-6">{sections({})}</div>
        )}
      </CardBody>
    </Card>
  );
}

export function LogoForm({ hasLogo, canEdit }: { hasLogo: boolean; canEdit: boolean }) {
  const t = useTranslations("company");
  const tr = useTranslations();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [version, setVersion] = useState(0);
  return (
    <Card className="h-fit">
      <CardHeader title={t("logo")} description={t("logoHelp")} />
      <CardBody className="space-y-4">
        <div className="flex h-32 items-center justify-center rounded-md border border-border bg-surface">
          {hasLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/files/logo?v=${version}`} alt={t("logo")} className="max-h-28 max-w-full object-contain" />
          ) : (
            <span className="text-sm text-muted">{t("noLogo")}</span>
          )}
        </div>
        {canEdit ? (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(undefined);
              const fd = new FormData(e.currentTarget);
              const file = fd.get("file");
              if (file instanceof File && file.size > LOGO_MAX_BYTES) return setError(tr("errors.fileTooLarge"));
              setPending(true);
              let res;
              try {
                res = await uploadCompanyLogoAction(fd);
              } catch {
                return setError(tr("errors.generic"));
              } finally {
                setPending(false);
              }
              if (!res.ok) {
                const key = res.error.fieldErrors?.file?.[0] ?? res.error.messageKey;
                return setError(tr.has(key) ? tr(key) : tr("errors.generic"));
              }
              toast.success(t("logoSaved"));
              setVersion((v) => v + 1);
              router.refresh();
            }}
          >
            <input name="file" type="file" accept="image/png,image/jpeg,image/webp" required aria-label={t("logo")} className="block w-full text-sm" />
            {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
            <Button type="submit" variant="secondary" loading={pending} className="w-full">{t("uploadLogo")}</Button>
          </form>
        ) : null}
      </CardBody>
    </Card>
  );
}
