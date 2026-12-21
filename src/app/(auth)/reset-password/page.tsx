"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useTranslations } from "next-intl";
import { authClient } from "@/platform/auth/auth-client";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth/auth-card";

function ResetForm() {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const token = useSearchParams().get("token");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  if (!token) return <FormError message={t("resetInvalid")} />;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    const fd = new FormData(e.currentTarget);
    const { error } = await authClient.resetPassword({ newPassword: String(fd.get("password")), token: token! });
    setPending(false);
    if (error) {
      setError(error.status === 429 ? te("tooManyAttempts") : error.code === "PASSWORD_TOO_SHORT" ? te("password_min") : t("resetInvalid"));
      return;
    }
    setDone(true);
  }

  return done ? (
    <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
      {t("resetDone")} <Link href="/login" className="font-medium underline">{t("login")}</Link>
    </p>
  ) : (
    <form onSubmit={onSubmit} noValidate>
      <FormError message={error} />
      <Field label={t("newPassword")} name="password" type="password" autoComplete="new-password" help={t("passwordHelp")} />
      <SubmitButton pending={pending}>{t("resetSubmit")}</SubmitButton>
    </form>
  );
}

export default function ResetPasswordPage() {
  const t = useTranslations("auth");
  return (
    <AuthCard title={t("resetTitle")}>
      <Suspense>
        <ResetForm />
      </Suspense>
    </AuthCard>
  );
}
