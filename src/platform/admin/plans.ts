import { z } from "zod";
import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import { DEFAULT_MESSAGE, type ActionResult } from "@/platform/actions/errors";
import { MODULES, isModuleKey } from "@/platform/tenancy/modules";
import { isUniqueViolation } from "@/platform/db/errors";
import type { PlanLimits } from "@/platform/tenancy/limits";

// Empty = unlimited (null); otherwise a whole number ≥ 1.
const limit = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? null : v),
  z.coerce.number().int().min(1).max(100_000).nullable(),
);

const planSchema = z.object({
  code: z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z][A-Z0-9_]{2,30}$/, { message: "errors.code_format" })),
  name: z.object({
    fr: z.string().trim().min(2, { message: "errors.required" }).max(60),
    ar: z.string().trim().min(2, { message: "errors.required" }).max(60),
    en: z.string().trim().min(2, { message: "errors.required" }).max(60),
  }),
  priceMad: z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/, { message: "errors.amount_format" }),
  limits: z.object({ maxUsers: limit, maxBranches: limit, maxWarehouses: limit }, { message: "errors.limit_format" }),
  period: z.enum(["MONTH", "YEAR", "LIFETIME"]).default("MONTH"),
  // Number of companies that can buy this plan (e.g. 15 lifetime seats); empty = no cap.
  maxSubscriptions: limit.optional().transform((v) => v ?? null),
  modules: z.array(z.string()).refine((ms) => ms.every(isModuleKey), { message: "errors.module_unknown" })
    .refine((ms) => ms.every((k) => (MODULES.find((m) => m.key === k)?.requires ?? []).every((r) => ms.includes(r))), { message: "errors.module_requires" }),
  active: z.coerce.boolean(),
});
type PlanInput = z.output<typeof planSchema>;

type Fail = ActionResult<never>;
const forbidden: Fail = { ok: false, error: { code: "FORBIDDEN", messageKey: DEFAULT_MESSAGE.FORBIDDEN } };
const conflict: Fail = { ok: false, error: { code: "CONFLICT", messageKey: "errors.code_taken", fieldErrors: { code: ["errors.code_taken"] } } };

function parse(raw: unknown): { ok: true; data: PlanInput } | Fail {
  const r = planSchema.safeParse(raw);
  if (r.success) return { ok: true, data: r.data };
  // Nested errors (limits.maxUsers, name.fr) are reported on their top-level field.
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of r.error.issues) (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
  return { ok: false, error: { code: "VALIDATION", messageKey: DEFAULT_MESSAGE.VALIDATION, fieldErrors } };
}

const toData = (p: PlanInput) => ({ name: p.name, priceMad: p.priceMad, period: p.period, maxSubscriptions: p.maxSubscriptions, limits: p.limits satisfies PlanLimits, modules: p.modules, active: p.active });

export async function listPlans() {
  const plans = await platformDb.plan.findMany({ orderBy: { priceMad: "asc" }, include: { _count: { select: { tenants: true } } } });
  return plans.map(({ _count, ...p }) => ({ ...p, limits: p.limits as PlanLimits, tenantCount: _count.tenants }));
}

export async function createPlan(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string }>> {
  if (!(await isPlatformAdmin(adminUserId))) return forbidden;
  const parsed = parse(raw);
  if (!parsed.ok) return parsed;
  try {
    return await platformDb.$transaction(async (tx) => {
      const plan = await tx.plan.create({ data: { code: parsed.data.code, ...toData(parsed.data) } });
      await tx.auditLog.create({ data: { tenantId: null, userId: adminUserId, action: "plan.create", entity: "plan", entityId: plan.id, after: plan } });
      return { ok: true as const, data: { id: plan.id } };
    });
  } catch (e) {
    if (isUniqueViolation(e)) return conflict;
    throw e;
  }
}

/** The code identifies the plan and never changes. Modules removed from the plan are switched off for its tenants. */
export async function updatePlan(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: string }>> {
  if (!(await isPlatformAdmin(adminUserId))) return forbidden;
  const parsed = parse(raw);
  if (!parsed.ok) return parsed;
  const input = parsed.data;
  return platformDb.$transaction(async (tx) => {
    const before = await tx.plan.findUnique({ where: { code: input.code } });
    if (!before) return { ok: false as const, error: { code: "NOT_FOUND" as const, messageKey: DEFAULT_MESSAGE.NOT_FOUND } };
    const after = await tx.plan.update({ where: { id: before.id }, data: toData(input) });
    await tx.auditLog.create({ data: { tenantId: null, userId: adminUserId, action: "plan.update", entity: "plan", entityId: before.id, before, after } });

    const removed = before.modules.filter((m) => !input.modules.includes(m));
    if (removed.length > 0) {
      const affected = await tx.tenantModule.findMany({
        where: { moduleKey: { in: removed }, enabled: true, tenant: { planId: before.id } }, select: { tenantId: true, moduleKey: true },
      });
      for (const a of affected) {
        await tx.tenantModule.update({ where: { tenantId_moduleKey: a }, data: { enabled: false } });
        await tx.auditLog.create({
          data: { tenantId: a.tenantId, userId: adminUserId, action: "platform.module_removed", entity: "tenant_module", entityId: a.moduleKey, after: { module: a.moduleKey, plan: input.code } },
        });
      }
    }
    return { ok: true as const, data: { id: before.id } };
  });
}
