"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { acceptInvitationAction, type AcceptState } from "@/modules/users/members/actions";
import { Field, FormError, SubmitButton } from "@/components/auth/auth-card";

export function AcceptInvitationForm({ token, needsPassword }: { token: string; needsPassword: boolean }) {
  const t = useTranslations("auth");
  const tr = useTranslations();
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptInvitationAction, undefined);

  if (state?.done) {
    return (
      <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
        {t("invitationAccepted")} <Link href="/login" className="font-medium underline">{t("login")}</Link>
      </p>
    );
  }
  return (
    <form action={action} noValidate>
      <FormError message={state?.error ? tr(state.error) : undefined} />
      <input type="hidden" name="token" value={token} />
      {needsPassword ? (
        <>
          <Field label={t("ownerName")} name="name" autoComplete="name" />
          <Field label={t("password")} name="password" type="password" autoComplete="new-password" help={t("passwordHelp")} />
        </>
      ) : null}
      <SubmitButton pending={pending}>{t("invitationAccept")}</SubmitButton>
    </form>
  );
}
