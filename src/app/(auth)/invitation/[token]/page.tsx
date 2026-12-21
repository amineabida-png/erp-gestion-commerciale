import { getTranslations } from "next-intl/server";
import { getInvitation } from "@/modules/users/members/invitations";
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
  return (
    <AuthCard title={t("invitationTitle")} subtitle={t("invitationSubtitle", { company: info.companyName, email: info.email })}>
      <AcceptInvitationForm token={decoded} needsPassword={info.needsPassword} />
    </AuthCard>
  );
}
