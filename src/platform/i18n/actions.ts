"use server";

import { cookies, headers } from "next/headers";
import { auth } from "@/platform/auth/auth";
import { appDb } from "@/platform/db/client";
import { isLocale, LOCALE_COOKIE } from "./config";

/** Stores the chosen language in a cookie (1 year) and on the user profile when signed in. */
export async function setLocaleAction(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production",
  });
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) await appDb.user.update({ where: { id: session.user.id }, data: { locale } });
}
