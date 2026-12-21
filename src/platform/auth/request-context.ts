import "server-only";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { auth } from "./auth";
import { resolveContext, UnauthenticatedError, type Locale, type RequestContext } from "./context";
import { isLocale } from "@/platform/i18n/config";

import { trustedClientIp } from "@/platform/security/client-ip";

/** See trustedClientIp: never the client-controlled first X-Forwarded-For element. */
export const clientIp = trustedClientIp;

/** Session → active tenant → membership, re-checked on every request. */
export async function getRequestContext(): Promise<RequestContext> {
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  if (!session) throw new UnauthenticatedError();
  const locale = await getLocale();
  return resolveContext({
    userId: session.user.id,
    activeTenantId: (session.session as { activeTenantId?: string | null }).activeTenantId ?? null,
    sessionId: session.session.id,
    supportGrantId: (session.session as { supportGrantId?: string | null }).supportGrantId ?? null,
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
    locale: (isLocale(locale) ? locale : "fr") as Locale,
  });
}

export async function getSessionOrNull() {
  return auth.api.getSession({ headers: await headers() });
}
