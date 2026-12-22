"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { disableMemberSpec, inviteMemberSpec, listMembersSpec, updateMemberRoleSpec } from "./specs";
import { acceptInvitation, InvitationError } from "./invitations";
import { getSessionOrNull } from "@/platform/auth/request-context";

const _list = defineAction(listMembersSpec);
const _invite = defineAction(inviteMemberSpec);
const _update = defineAction(updateMemberRoleSpec);
const _disable = defineAction(disableMemberSpec);

export async function listMembersAction() {
  return _list({});
}
export async function inviteMemberAction(raw: unknown) {
  const res = await _invite(raw);
  if (res.ok) revalidatePath("/settings/members");
  return res;
}
export async function updateMemberRoleAction(raw: unknown) {
  const res = await _update(raw);
  if (res.ok) revalidatePath("/settings/members");
  return res;
}
export async function disableMemberAction(raw: unknown) {
  const res = await _disable(raw);
  if (res.ok) revalidatePath("/settings/members");
  return res;
}

export type AcceptState = { error?: string; done?: boolean } | undefined;

export async function acceptInvitationAction(_prev: AcceptState, formData: FormData): Promise<AcceptState> {
  try {
    await acceptInvitation(String(formData.get("token") ?? ""), {
      name: formData.get("name") ? String(formData.get("name")) : undefined,
      password: formData.get("password") ? String(formData.get("password")) : undefined,
    }, { sessionUserId: (await getSessionOrNull())?.user.id ?? null });
    return { done: true };
  } catch (e) {
    if (e instanceof InvitationError) {
      return { error: e.code === "PASSWORD_REQUIRED" ? "errors.password_min" : e.code === "NAME_REQUIRED" ? "errors.required" : e.code === "LOGIN_REQUIRED" ? "auth.invitationLoginRequired" : "auth.invitationInvalid" };
    }
    console.error("acceptInvitation failed", e);
    return { error: "errors.generic" };
  }
}
