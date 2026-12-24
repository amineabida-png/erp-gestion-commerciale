import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { MODULES, isModuleKey, type ModuleKey } from "@/platform/tenancy/modules";
import { getPlanForTenant } from "@/platform/tenancy/limits";

const input = z.object({
  key: z.string().refine(isModuleKey, { message: "errors.validation" }),
  enabled: z.boolean(),
});

type Tx = Parameters<ActionSpec<unknown, unknown>["handler"]>[0]["tx"];
type Ctx = Parameters<ActionSpec<unknown, unknown>["handler"]>[0]["ctx"];

/** Turns a module on or off with the plan and dependency rules; shared by the modules page and the activity setting. */
export async function applyModuleToggle(tx: Tx, ctx: Ctx, key: ModuleKey, enabledWanted: boolean) {
  const plan = await getPlanForTenant(tx, ctx.tenantId);
  const rows = await tx.tenantModule.findMany();
  const enabled = new Set(rows.filter((r) => r.enabled).map((r) => r.moduleKey));
  const def = MODULES.find((m) => m.key === key)!;

  if (enabledWanted) {
    if (!plan.modules.includes(key)) throw new ActionError("LIMIT_REACHED", "errors.moduleNotInPlan");
    if ((def.requires ?? []).some((r) => !enabled.has(r))) throw new ActionError("CONFLICT", "errors.moduleRequires");
  } else if (MODULES.some((m) => m.implemented && enabled.has(m.key) && m.requires?.includes(key))) {
    // A module not implemented as such (placeholder) never blocks: it has no screen depending on the other one.
    throw new ActionError("CONFLICT", "errors.moduleRequiredBy");
  }

  const before = rows.find((r) => r.moduleKey === key) ?? null;
  await tx.tenantModule.upsert({
    where: { tenantId_moduleKey: { tenantId: ctx.tenantId, moduleKey: key } },
    update: { enabled: enabledWanted },
    create: { tenantId: ctx.tenantId, moduleKey: key, enabled: enabledWanted },
  });
  await recordAudit(tx, ctx, { action: "module.update", entity: "tenant_module", entityId: key, before, after: { key, enabled: enabledWanted } });
}

export const setTenantModuleSpec: ActionSpec<z.infer<typeof input>, { key: ModuleKey; enabled: boolean }> = {
  permission: "settings.modules.update",
  input,
  handler: async ({ ctx, input, tx }) => {
    const key = input.key as ModuleKey;
    await applyModuleToggle(tx, ctx, key, input.enabled);
    return { key, enabled: input.enabled };
  },
};

export type ModuleStatus = { key: ModuleKey; implemented: boolean; inPlan: boolean; enabled: boolean };

export async function listModuleStatus(tx: Parameters<ActionSpec<unknown, unknown>["handler"]>[0]["tx"], tenantId: string): Promise<ModuleStatus[]> {
  const plan = await getPlanForTenant(tx, tenantId);
  const rows = await tx.tenantModule.findMany();
  return MODULES.map((m) => ({
    key: m.key,
    implemented: m.implemented,
    inPlan: plan.modules.includes(m.key),
    enabled: rows.some((r) => r.moduleKey === m.key && r.enabled),
  }));
}

export const listModulesSpec: ActionSpec<Record<string, never>, ModuleStatus[]> = {
  permission: "settings.modules.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) => listModuleStatus(tx, ctx.tenantId),
};
