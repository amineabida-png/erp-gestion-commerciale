import { z, type ZodType } from "zod";
import type { Permission } from "@/platform/permissions/catalog";
import { can } from "@/platform/permissions/can";
import type { RequestContext } from "@/platform/auth/context";
import { NoActiveTenantError, UnauthenticatedError } from "@/platform/auth/context";
import { withTenant, type Tx } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit/audit";
import { assertModuleEnabled, type ModuleKey } from "@/platform/tenancy/modules";
import { ActionError, DEFAULT_MESSAGE, type ActionResult } from "./errors";

export type ActionSpec<I, O> = {
  permission: Permission;
  input: ZodType<I>;
  module?: ModuleKey;
  /** Optional automatic audit row; handlers needing before/after call recordAudit themselves. */
  audit?: { action: string; entity: string };
  /** Write allowed while READ_ONLY (never while SUSPENDED): only for what gets a company out of read-only, e.g. declaring a payment. */
  allowWhenReadOnly?: boolean;
  handler: (args: { ctx: RequestContext; input: I; tx: Tx }) => Promise<O>;
};

const fail = (code: keyof typeof DEFAULT_MESSAGE, messageKey = DEFAULT_MESSAGE[code], fieldErrors?: Record<string, string[]>) =>
  ({ ok: false as const, error: fieldErrors ? { code, messageKey, fieldErrors } : { code, messageKey } });

const isReadAction = (p: Permission) => p.endsWith(".view") || p.endsWith(".export");

/**
 * The single entry point for server-side business operations, in this order:
 * tenant status → permission → validation → transaction(app.tenant_id) → module → handler → audit.
 */
export async function runAction<I, O>(spec: ActionSpec<I, O>, ctx: RequestContext, raw: unknown): Promise<ActionResult<O>> {
  const res = await runActionInner(spec, ctx, raw);
  if (!res.ok && ctx.isSupportSession) {
    // Every attempt by platform support is visible to the customer, including refused ones.
    const { recordSupportDenied } = await import("@/platform/support/audit");
    await recordSupportDenied(ctx, spec.permission, res.error.code).catch((e) => console.error("[support] audit refusé", e));
  }
  return res;
}

async function runActionInner<I, O>(spec: ActionSpec<I, O>, ctx: RequestContext, raw: unknown): Promise<ActionResult<O>> {
  const blocked = ctx.tenantStatus === "SUSPENDED" || (ctx.tenantStatus === "READ_ONLY" && !spec.allowWhenReadOnly);
  if (blocked && !isReadAction(spec.permission)) {
    return fail("READ_ONLY");
  }
  if (!can(ctx.permissions, spec.permission)) return fail("FORBIDDEN");

  const parsed = spec.input.safeParse(raw);
  if (!parsed.success) {
    return fail("VALIDATION", DEFAULT_MESSAGE.VALIDATION, z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  }

  try {
    const data = await withTenant(ctx, async (tx) => {
      if (spec.module) await assertModuleEnabled(tx, spec.module);
      const out = await spec.handler({ ctx, input: parsed.data, tx });
      if (ctx.isSupportSession && !spec.audit) {
        // Support sessions are read-only, and every access is traced for the customer to see.
        await recordAudit(tx, ctx, { action: "support.read", entity: spec.permission });
      }
      if (spec.audit) {
        const entityId = (out as { id?: unknown } | null)?.id;
        await recordAudit(tx, ctx, { ...spec.audit, entityId: typeof entityId === "string" ? entityId : null, after: out });
      }
      return out;
    });
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ActionError) return fail(e.code, e.messageKey, e.fieldErrors);
    console.error("[action] erreur interne", { permission: spec.permission, tenantId: ctx.tenantId, error: e });
    return fail("INTERNAL");
  }
}

/** Wraps a spec for use as a Next.js server action (context resolved per request). */
export function defineAction<I, O>(spec: ActionSpec<I, O>) {
  return async (raw: unknown): Promise<ActionResult<O>> => {
    const { getRequestContext } = await import("@/platform/auth/request-context");
    let ctx: RequestContext;
    try {
      ctx = await getRequestContext();
    } catch (e) {
      if (e instanceof UnauthenticatedError || e instanceof NoActiveTenantError) return fail("UNAUTHENTICATED");
      throw e;
    }
    return runAction(spec, ctx, raw);
  };
}
