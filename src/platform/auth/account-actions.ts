"use server";

import { cookies } from "next/headers";
import { getSessionOrNull } from "./request-context";
import { changePassword, updateProfile } from "./account";
import { DEFAULT_MESSAGE, type ActionResult } from "@/platform/actions/errors";
import { LOCALE_COOKIE } from "@/platform/i18n/config";

const unauthenticated: ActionResult<never> = { ok: false, error: { code: "UNAUTHENTICATED", messageKey: DEFAULT_MESSAGE.UNAUTHENTICATED } };

export async function updateProfileAction(raw: unknown) {
  const session = await getSessionOrNull();
  if (!session) return unauthenticated;
  const res = await updateProfile(session.user.id, raw);
  const locale = (raw as { locale?: string })?.locale;
  if (res.ok && locale) {
    (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  }
  return res;
}

export async function changePasswordAction(raw: unknown) {
  const session = await getSessionOrNull();
  if (!session) return unauthenticated;
  return changePassword(session.user.id, session.session.id, raw);
}
