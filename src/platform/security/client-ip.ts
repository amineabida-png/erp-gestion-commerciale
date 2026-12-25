import { isIP } from "node:net";

/**
 * Client IP for rate limiting and audit. Behind Railway's proxy, X-Real-IP is set by the proxy and
 * X-Forwarded-For gets the real client appended LAST; the first X-Forwarded-For element is whatever
 * the client sent, so it is never trusted. Verified in production on 2026-12-25: with forged X-Real-IP and
 * X-Forwarded-For headers, the session recorded the visitor's real address (Railway overwrites X-Real-IP).
 */
export function trustedClientIp(h: Headers): string | null {
  const real = h.get("x-real-ip")?.trim();
  if (real && isIP(real)) return real;
  const last = h.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return last && isIP(last) ? last : null;
}
