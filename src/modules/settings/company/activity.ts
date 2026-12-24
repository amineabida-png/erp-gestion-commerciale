import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { can } from "@/platform/permissions/can";
import { isModuleEnabled } from "@/platform/tenancy/modules";
import { getPlanForTenant } from "@/platform/tenancy/limits";
import { applyModuleToggle } from "@/modules/settings/modules/specs";

// Activity of the company (owner's decision of 24/12/2026): business type, and stock managed or not. "Without stock"
// turns the inventory module off: delivery notes and receipts no longer move any stock and their menus are hidden;
// existing stock data is kept and comes back when the stock is turned on again.

export const ACTIVITY_TYPES = ["SERVICES", "COMMERCE", "INDUSTRY", "CONSTRUCTION", "OTHER"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export type ActivitySetting = { activity: ActivityType | null; withStock: boolean; stockInPlan: boolean };

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;

export const getActivitySettingSpec: ActionSpec<Record<string, never>, ActivitySetting> = {
  permission: "settings.company.view", input: empty,
  handler: async ({ ctx, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { activityType: true } });
    const plan = await getPlanForTenant(tx, ctx.tenantId);
    return { activity: s?.activityType ?? null, withStock: await isModuleEnabled(tx, "inventory"), stockInPlan: plan.modules.includes("inventory") };
  },
};

const input = z.object({
  activity: z.preprocess((v) => (v === "" ? null : v), z.enum(ACTIVITY_TYPES, { message: "errors.validation" }).nullable()),
  // A checkbox sends "on" when ticked and nothing otherwise.
  withStock: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()),
});
export const updateActivitySettingSpec: ActionSpec<z.output<typeof input>, ActivitySetting> = {
  permission: "settings.company.update", input: input as unknown as z.ZodType<z.output<typeof input>>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { activityType: true } });
    const stockBefore = await isModuleEnabled(tx, "inventory");
    if (input.withStock !== stockBefore) {
      if (!can(ctx.permissions, "settings.modules.update")) throw new ActionError("FORBIDDEN", "errors.forbidden");
      await applyModuleToggle(tx, ctx, "inventory", input.withStock);
    }
    await tx.tenantSettings.upsert({ where: { tenantId: ctx.tenantId }, update: { activityType: input.activity }, create: { tenantId: ctx.tenantId, activityType: input.activity } });
    await recordAudit(tx, ctx, {
      action: "company.activity_update", entity: "tenant_settings",
      before: { activity: before?.activityType ?? null, withStock: stockBefore }, after: { activity: input.activity, withStock: input.withStock },
    });
    const plan = await getPlanForTenant(tx, ctx.tenantId);
    return { activity: input.activity, withStock: input.withStock, stockInPlan: plan.modules.includes("inventory") };
  },
};

/** Kind proposed for a new product: "service" for a services company, "stocked good" otherwise (always changeable). */
export const defaultProductKindSpec: ActionSpec<Record<string, never>, { kind: "STOCK" | "SERVICE" }> = {
  permission: "catalog.products.create", input: empty,
  handler: async ({ ctx, tx }) => {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { activityType: true } });
    return { kind: s?.activityType === "SERVICES" ? "SERVICE" : "STOCK" };
  },
};
