"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signupAction, type FormState } from "@/platform/auth/actions";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth/auth-card";

export default function SignupPage() {
  const t = useTranslations("auth");
  const tr = useTranslations();
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(signupAction, undefined);
  const fe = (name: string) => state?.fieldErrors?.[name]?.map((k) => tr(k));

  return (
    <AuthCard title={t("signupTitle")} subtitle={t("signupSubtitle")}>
      <form action={action} noValidate>
        <FormError message={state?.error ? tr(state.error) : undefined} />
        <input type="hidden" name="locale" value={locale} />
        <Field label={t("legalName")} name="legalName" autoComplete="organization" errors={fe("legalName")} />
        <Field label={t("ice")} name="ice" help={t("iceHelp")} errors={fe("ice")} />
        <Field label={t("city")} name="city" autoComplete="address-level2" errors={fe("city")} />
        <Field label={t("ownerName")} name="ownerName" autoComplete="name" errors={fe("ownerName")} />
        <Field label={t("email")} name="email" type="email" autoComplete="email" errors={fe("email")} />
        <Field label={t("password")} name="password" type="password" autoComplete="new-password" help={t("passwordHelp")} errors={fe("password")} />
        <SubmitButton pending={pending}>{t("signup")}</SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-gray-600">
        {t("haveAccount")} <Link href="/login" className="text-blue-700 hover:underline">{t("login")}</Link>
      </p>
    </AuthCard>
  );
}
