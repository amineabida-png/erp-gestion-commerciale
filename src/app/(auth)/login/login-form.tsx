"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { authClient } from "@/platform/auth/auth-client";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth/auth-card";

export function LoginForm({ canResetPassword, next }: { canResetPassword: boolean; next: string | null }) {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(undefined);
    const fd = new FormData(e.currentTarget);
    const { error } = await authClient.signIn.email({
      email: String(fd.get("email")),
      password: String(fd.get("password")),
    });
    setPending(false);
    if (error) {
      setError(error.status === 429 ? te("tooManyAttempts") : te("invalidCredentials"));
      return;
    }
    router.push(next ?? "/");
    router.refresh();
  }

  return (
    <AuthCard title={t("loginTitle")} subtitle={t("loginSubtitle")}>
      <form onSubmit={onSubmit} noValidate>
        <FormError message={error} />
        <Field label={t("email")} name="email" type="email" autoComplete="email" />
        <Field label={t("password")} name="password" type="password" autoComplete="current-password" />
        {canResetPassword ? (
          <div className="mb-4 text-end text-sm">
            <Link href="/forgot-password" className="text-accent hover:underline">{t("forgotLink")}</Link>
          </div>
        ) : null}
        <SubmitButton pending={pending}>{t("login")}</SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        {t("noAccount")} <Link href="/signup" className="text-accent hover:underline">{t("createAccount")}</Link>
      </p>
    </AuthCard>
  );
}
