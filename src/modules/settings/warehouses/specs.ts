import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { assertWithinLimit } from "@/platform/tenancy/limits";
import { isUniqueViolation } from "@/platform/db/errors";
import type { Tx } from "@/platform/db/tenant";
import { assertBranchInScope, codeSchema, idSchema } from "../shared";

const fields = {
  name: z.string().trim().min(2, { message: "errors.required" }).max(120),
  branchId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
};
const createInput = z.object({ code: codeSchema, ...fields });
const updateInput = z.object({ id: z.uuid(), ...fields });

// Foreign keys are checked by PostgreSQL WITHOUT row-level security: an id from another
// tenant would be accepted by the FK. Always re-read referenced rows through RLS first.
async function assertOwnBranch(tx: Tx, branchId?: string) {
  if (!branchId) return;
  if (!(await tx.branch.findUnique({ where: { id: branchId } }))) throw new ActionError("NOT_FOUND", "errors.notFound");
}

export const listWarehousesSpec: ActionSpec<Record<string, never>, { id: string; code: string; name: string; active: boolean; branchId: string | null }[]> = {
  permission: "settings.warehouses.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) =>
    tx.warehouse.findMany({
      where: ctx.branchScope === "ALL" ? {} : { branchId: { in: ctx.branchScope } },
      orderBy: [{ active: "desc" }, { code: "asc" }], select: { id: true, code: true, name: true, active: true, branchId: true } ,
    }),
};

export const createWarehouseSpec: ActionSpec<z.output<typeof createInput>, { id: string }> = {
  permission: "settings.warehouses.create",
  input: createInput as unknown as z.ZodType<z.output<typeof createInput>>,
  handler: async ({ ctx, input, tx }) => {
    assertBranchInScope(ctx, input.branchId);
    await assertWithinLimit(tx, ctx.tenantId, "maxWarehouses");
    await assertOwnBranch(tx, input.branchId);
    if (await tx.warehouse.findFirst({ where: { code: input.code } })) {
      throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
    }
    try {
      const w = await tx.warehouse.create({ data: { tenantId: ctx.tenantId, code: input.code, name: input.name, branchId: input.branchId ?? null } });
      await recordAudit(tx, ctx, { action: "warehouse.create", entity: "warehouse", entityId: w.id, after: w });
      return { id: w.id };
    } catch (e) {
      if (isUniqueViolation(e)) throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
      throw e;
    }
  },
};

export const updateWarehouseSpec: ActionSpec<z.output<typeof updateInput>, { id: string }> = {
  permission: "settings.warehouses.update",
  input: updateInput as unknown as z.ZodType<z.output<typeof updateInput>>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.warehouse.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    assertBranchInScope(ctx, before.branchId);
    assertBranchInScope(ctx, input.branchId);
    await assertOwnBranch(tx, input.branchId);
    const after = await tx.warehouse.update({ where: { id: input.id }, data: { name: input.name, branchId: input.branchId ?? null } });
    await recordAudit(tx, ctx, { action: "warehouse.update", entity: "warehouse", entityId: after.id, before, after });
    return { id: after.id };
  },
};

export const archiveWarehouseSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "settings.warehouses.delete",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.warehouse.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    assertBranchInScope(ctx, before.branchId);
    const after = await tx.warehouse.update({ where: { id: input.id }, data: { active: false } });
    await recordAudit(tx, ctx, { action: "warehouse.archive", entity: "warehouse", entityId: after.id, before, after });
    return { id: after.id };
  },
};
