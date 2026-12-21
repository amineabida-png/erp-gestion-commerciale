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

/** Runs a read spec for a page; a missing permission shows a 404 (no hint that the page exists). */
export async function loadForPage<I, O>(spec: ActionSpec<I, O>, input: unknown, ctx?: RequestContext): Promise<O> {
  const c = ctx ?? (await pageContext());
  const res = await runAction(spec, c, input);
  if (!res.ok) {
    if (res.error.code === "FORBIDDEN" || res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.code);
  }
  return res.data;
}
