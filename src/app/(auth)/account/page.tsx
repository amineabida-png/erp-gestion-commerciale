import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionOrNull } from "@/platform/auth/request-context";
import { AuthCard } from "@/components/auth/auth-card";
import { AccountForms } from "./account-forms";
import { Toaster } from "@/components/ui/toast";

export default async function AccountPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login?next=/account");
  const t = await getTranslations("account");
  const locale = (session.user as { locale?: string | null }).locale ?? "fr";
  return (
    <AuthCard title={t("title")} subtitle={t("subtitle")}>
      <p className="mb-4 text-sm"><span className="text-muted">{t("email")} : </span><span dir="ltr">{session.user.email}</span></p>
      <AccountForms name={session.user.name} locale={["fr", "ar", "en"].includes(locale) ? locale : "fr"} />
      <Toaster />
      <p className="mt-6 text-sm"><Link href="/" className="font-medium text-accent hover:underline">{t("back")}</Link></p>
    </AuthCard>
  );
}
