"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { authClient } from "@/platform/auth/auth-client";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth/auth-card";

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    const fd = new FormData(e.currentTarget);
    const { error } = await authClient.requestPasswordReset({ email: String(fd.get("email")), redirectTo: "/reset-password" });
    setPending(false);
    // Same message whether or not the account exists (no account enumeration).
    if (error?.status === 429) setError(te("tooManyAttempts"));
    else setSent(true);
  }

  return (
    <AuthCard title={t("forgotTitle")} subtitle={t("forgotSubtitle")}>
      {sent ? (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">{t("forgotSent")}</p>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <FormError message={error} />
          <Field label={t("email")} name="email" type="email" autoComplete="email" />
          <SubmitButton pending={pending}>{t("sendLink")}</SubmitButton>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link href="/login" className="text-accent hover:underline">{t("login")}</Link></p>
    </AuthCard>
  );
}
