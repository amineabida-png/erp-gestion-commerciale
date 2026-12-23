import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

// Optimistic gate only: redirects visitors without a session cookie. The real check
// (session + active membership + permissions) runs on the server for every request.
const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password", "/invitation"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (!getSessionCookie(request)) return NextResponse.redirect(new URL("/login", request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/|_next/|favicon.ico|robots.txt|sw.js|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|ico|webp|woff2?)$).*)"],
};
