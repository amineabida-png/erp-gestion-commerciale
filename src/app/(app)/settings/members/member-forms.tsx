"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, UserPlus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, FormField, Input, Select } from "@/components/ui/form-field";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { disableMemberAction, inviteMemberAction, updateMemberRoleAction } from "@/modules/users/members/actions";

type Option = { id: string; label: string };
type Member = { membershipId: string; name: string; roleId: string; branchScope: "ALL" | "LIST"; branchIds: string[] };

export function MemberDialog({ mode, roles, branches, member }: { mode: "invite" | "edit"; roles: Option[]; branches: Option[]; member?: Member }) {
  const t = useTranslations("members");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"ALL" | "LIST">(member?.branchScope ?? "ALL");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  return (
    <Dialog
      open={open} onOpenChange={(o) => { setOpen(o); if (!o) setInviteUrl(null); }}
      title={mode === "invite" ? t("invite") : `${t("changeRole")} — ${member?.name}`}
      trigger={mode === "invite" ? <Button><UserPlus className="h-4 w-4" aria-hidden />{t("invite")}</Button> : <Button variant="secondary" size="sm">{t("changeRole")}</Button>}
    >
      {inviteUrl ? <InviteLink url={inviteUrl} /> : (
      <ActionForm
        action={mode === "invite" ? inviteMemberAction : updateMemberRoleAction}
        submitLabel={mode === "invite" ? t("invite") : tc("save")}
        successMessage={mode === "invite" ? t("invited") : tc("saved")}
        arrays={["branchIds"]}
        transform={(o) => ({ ...o, branchScope: scope, branchIds: scope === "ALL" ? [] : o.branchIds, ...(mode === "edit" ? { membershipId: member!.membershipId } : {}) })}
        onSuccess={(data) => {
          const url = (data as { inviteUrl?: string | null }).inviteUrl ?? null;
          if (url) setInviteUrl(url);
          else setOpen(false);
        }}
      >
        {(errors) => (
          <>
            {mode === "invite" ? (
              <FormField id="email" label={t("email")} errors={errors.email} required>{(p) => <Input {...p} name="email" type="email" dir="ltr" autoComplete="off" />}</FormField>
            ) : null}
            <FormField id="roleId" label={t("role")} errors={errors.roleId} required>
              {(p) => (
                <Select {...p} name="roleId" defaultValue={member?.roleId ?? roles[0]?.id}>
                  {roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </Select>
              )}
            </FormField>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t("scope")}</legend>
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex items-center gap-2 text-sm"><input type="radio" checked={scope === "ALL"} onChange={() => setScope("ALL")} /> {t("scopeAll")}</label>
                <label className="inline-flex items-center gap-2 text-sm"><input type="radio" checked={scope === "LIST"} onChange={() => setScope("LIST")} disabled={!branches.length} /> {t("scopeList")}</label>
              </div>
              {scope === "LIST" ? (
                <div className="grid gap-1 rounded-md border border-border p-3">
                  {branches.map((b) => <Checkbox key={b.id} name="branchIds" value={b.id} label={b.label} defaultChecked={member?.branchIds.includes(b.id)} />)}
                </div>
              ) : null}
              {errors.branchIds ? <p className="text-sm text-danger">{errors.branchIds.join(" ")}</p> : null}
            </fieldset>
          </>
        )}
      </ActionForm>
      )}
    </Dialog>
  );
}

/** Shown when no email is configured: the inviter passes the link on (message, WhatsApp…). */
function InviteLink({ url }: { url: string }) {
  const t = useTranslations("members");
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm">{t("inviteLinkHelp")}</p>
      <Input readOnly value={url} dir="ltr" aria-label={t("inviteLinkLabel")} onFocus={(e) => e.currentTarget.select()} />
      <Button
        variant="secondary"
        onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}
      >
        <Copy className="h-4 w-4" aria-hidden />{copied ? t("inviteLinkCopied") : t("inviteLinkCopy")}
      </Button>
    </div>
  );
}

export function DisableMemberButton({ membershipId, name }: { membershipId: string; name: string }) {
  const t = useTranslations("members");
  return <ConfirmAction label={t("disable")} title={t("disable")} message={t("disableConfirm", { name })} action={disableMemberAction} payload={{ membershipId }} successMessage={t("disabledDone")} />;
}

export function ReinviteButton({ email, roleId, branchScope, branchIds, disabled }: { email: string; roleId: string; branchScope: "ALL" | "LIST"; branchIds: string[]; disabled: boolean }) {
  const t = useTranslations("members");
  const label = disabled ? t("reinvite") : t("resend");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  return (
    <>
      <ConfirmAction
        label={label} title={label} message={t("reinviteConfirm", { email })} confirmLabel={label}
        action={inviteMemberAction} payload={{ email, roleId, branchScope, branchIds }} successMessage={t("invited")}
        onSuccess={(data) => setInviteUrl(data.inviteUrl)}
      />
      <Dialog open={!!inviteUrl} onOpenChange={(o) => { if (!o) setInviteUrl(null); }} title={label}>
        {inviteUrl ? <InviteLink url={inviteUrl} /> : null}
      </Dialog>
    </>
  );
}
