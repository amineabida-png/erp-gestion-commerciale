"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { changePasswordAction, updateProfileAction } from "@/platform/auth/account-actions";

export function AccountForms({ name, locale }: { name: string; locale: string }) {
  const t = useTranslations("account");
  const pwd = useRef<HTMLDivElement>(null);
  return (
    <div className="space-y-8">
      <section aria-labelledby="profile-title">
        <h2 id="profile-title" className="mb-3 font-semibold">{t("profile")}</h2>
        <ActionForm action={updateProfileAction} submitLabel={t("save")} successMessage={t("saved")}>
          {(errors) => (
            <div className="grid gap-4">
              <FormField id="name" label={t("name")} errors={errors.name} required>{(p) => <Input {...p} name="name" defaultValue={name} autoComplete="name" />}</FormField>
              <FormField id="locale" label={t("locale")} errors={errors.locale} required>
                {(p) => (
                  <Select {...p} name="locale" defaultValue={locale}>
                    <option value="fr" lang="fr">Français</option><option value="ar" lang="ar">العربية</option><option value="en" lang="en">English</option>
                  </Select>
                )}
              </FormField>
            </div>
          )}
        </ActionForm>
      </section>
      <section aria-labelledby="password-title" ref={pwd}>
        <h2 id="password-title" className="mb-1 font-semibold">{t("password")}</h2>
        <p className="mb-3 text-sm text-muted">{t("passwordHelp")}</p>
        <ActionForm
          action={changePasswordAction} submitLabel={t("changePassword")} successMessage={t("passwordChanged")}
          onSuccess={() => pwd.current?.querySelectorAll("input").forEach((i) => { i.value = ""; })}
        >
          {(errors) => (
            <div className="grid gap-4">
              <FormField id="currentPassword" label={t("currentPassword")} errors={errors.currentPassword} required>
                {(p) => <Input {...p} name="currentPassword" type="password" autoComplete="current-password" />}
              </FormField>
              <FormField id="newPassword" label={t("newPassword")} help={t("newPasswordHelp")} errors={errors.newPassword} required>
                {(p) => <Input {...p} name="newPassword" type="password" autoComplete="new-password" />}
              </FormField>
              <FormField id="confirmPassword" label={t("confirmPassword")} errors={errors.confirmPassword} required>
                {(p) => <Input {...p} name="confirmPassword" type="password" autoComplete="new-password" />}
              </FormField>
            </div>
          )}
        </ActionForm>
      </section>
    </div>
  );
}
