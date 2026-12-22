import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { getInvitation } from "@/modules/users/members/invitations";
import { getSessionOrNull } from "@/platform/auth/request-context";
import { AuthCard, FormError } from "@/components/auth/auth-card";
import { AcceptInvitationForm } from "./accept-form";

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const decoded = decodeURIComponent(token);
  const t = await getTranslations("auth");
  const info = await getInvitation(decoded);
  if (!info) {
    return (
      <AuthCard title={t("invitationTitle")}>
        <FormError message={t("invitationInvalid")} />
      </AuthCard>
    );
  }
  // An existing account accepts only while signed in as that account.
  const session = info.needsPassword ? null : await getSessionOrNull();
  if (!info.needsPassword && session?.user.email !== info.email) {
    return (
      <AuthCard title={t("invitationTitle")} subtitle={t("invitationSubtitle", { company: info.companyName, email: info.email })}>
        <p role="status" className="rounded-md bg-info-subtle px-3 py-2 text-sm text-info">{t("invitationLoginFirst", { email: info.email })}</p>
        <p className="mt-6 text-center text-sm">
          <Link href={`/login?next=${encodeURIComponent(`/invitation/${encodeURIComponent(decoded)}`)}`} className="text-accent hover:underline">{t("login")}</Link>
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("invitationTitle")} subtitle={t("invitationSubtitle", { company: info.companyName, email: info.email })}>
      <AcceptInvitationForm token={decoded} needsPassword={info.needsPassword} />
    </AuthCard>
  );
}
