import "server-only";
import { notFound, redirect } from "next/navigation";
import { getRequestContext } from "@/platform/auth/request-context";
import { NoActiveTenantError, UnauthenticatedError, type RequestContext } from "@/platform/auth/context";
import { runAction, type ActionSpec } from "./define-action";

/** Resolves the page context; during a support session the page view itself is traced. */
export async function pageContext(path?: string): Promise<RequestContext> {
  try {
    const ctx = await getRequestContext();
    if (ctx.isSupportSession && path) {
      const { recordSupportPageView } = await import("@/platform/support/audit");
      await recordSupportPageView(ctx, path);
    }
    return ctx;
  } catch (e) {
    if (e instanceof UnauthenticatedError) redirect("/login");
    if (e instanceof NoActiveTenantError) redirect("/select-company");
    throw e;
  }
}

/**
 * Runs a read spec for a page. A missing permission, an unknown or malformed id (e.g. /customers/abc)
 * and a disabled module all show a 404: no hint that the page or the record exists.
 */
export async function loadForPage<I, O>(spec: ActionSpec<I, O>, input: unknown, ctx?: RequestContext): Promise<O> {
  const c = ctx ?? (await pageContext());
  const res = await runAction(spec, c, input);
  if (!res.ok) {
    if (["FORBIDDEN", "NOT_FOUND", "VALIDATION", "MODULE_DISABLED"].includes(res.error.code)) notFound();
    throw new Error(res.error.code);
  }
  return res.data;
}
