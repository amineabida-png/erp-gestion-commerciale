import "server-only";
import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/platform/auth/request-context";
import { isPlatformAdmin } from "./guard";

/**
 * Guards every /admin page and admin server action. Non-admins get a 404:
 * the admin space is not revealed (same policy as forbidden tenant pages).
 */
export async function requirePlatformAdmin() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!(await isPlatformAdmin(session.user.id))) notFound();
  return { userId: session.user.id, sessionId: session.session.id, email: session.user.email };
}
