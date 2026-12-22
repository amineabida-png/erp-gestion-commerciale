import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { mailConfigured } from "@/platform/mail/mailer";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotPasswordForm } from "./forgot-form";

export default async function ForgotPasswordPage() {
  if (mailConfigured()) return <ForgotPasswordForm />;
  const t = await getTranslations("auth");
  return (
    <AuthCard title={t("forgotTitle")}>
      <p role="status" className="rounded-md bg-info-subtle px-3 py-2 text-sm text-info">{t("forgotUnavailable")}</p>
      <p className="mt-6 text-center text-sm"><Link href="/login" className="text-accent hover:underline">{t("login")}</Link></p>
    </AuthCard>
  );
}
