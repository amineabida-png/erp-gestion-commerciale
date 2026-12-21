import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { assertWithinLimit } from "@/platform/tenancy/limits";
import { isUniqueViolation } from "@/platform/db/errors";
import { assertBranchInScope, codeSchema, idSchema, optionalText } from "../shared";

const branchFields = {
  name: z.string().trim().min(2, { message: "errors.required" }).max(120),
  address: optionalText(300),
  city: optionalText(100),
  managerUserId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
};
const createInput = z.object({ code: codeSchema, ...branchFields });
const updateInput = z.object({ id: z.uuid(), ...branchFields });

type Branch = { id: string; code: string; name: string; address: string | null; city: string | null; active: boolean; managerUserId: string | null };

export const listBranchesSpec: ActionSpec<Record<string, never>, Branch[]> = {
  permission: "settings.branches.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) =>
    tx.branch.findMany({
      where: ctx.branchScope === "ALL" ? {} : { id: { in: ctx.branchScope } },
      orderBy: [{ active: "desc" }, { code: "asc" }],
      select: { id: true, code: true, name: true, address: true, city: true, active: true, managerUserId: true },
    }),
};

async function assertManagerIsMember(tx: Parameters<ActionSpec<unknown, unknown>["handler"]>[0]["tx"], tenantId: string, userId?: string) {
  if (!userId) return;
  const m = await tx.membership.findFirst({ where: { tenantId, userId, status: "ACTIVE" } });
  if (!m) throw new ActionError("VALIDATION", "errors.validation", { managerUserId: ["errors.notFound"] });
}

export const createBranchSpec: ActionSpec<z.output<typeof createInput>, { id: string }> = {
  permission: "settings.branches.create",
  input: createInput as unknown as z.ZodType<z.output<typeof createInput>>,
  handler: async ({ ctx, input, tx }) => {
    // A branch-scoped member cannot create branches outside their scope (a new branch is in nobody's list).
    if (ctx.branchScope !== "ALL") throw new ActionError("FORBIDDEN", "errors.forbidden");
    await assertWithinLimit(tx, ctx.tenantId, "maxBranches");
    await assertManagerIsMember(tx, ctx.tenantId, input.managerUserId);
    if (await tx.branch.findFirst({ where: { code: input.code } })) {
      throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
    }
    try {
      const b = await tx.branch.create({
        data: { tenantId: ctx.tenantId, code: input.code, name: input.name, address: input.address ?? null, city: input.city ?? null, managerUserId: input.managerUserId ?? null },
      });
      await recordAudit(tx, ctx, { action: "branch.create", entity: "branch", entityId: b.id, after: b });
      return { id: b.id };
    } catch (e) {
      if (isUniqueViolation(e)) throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
      throw e;
    }
  },
};

export const updateBranchSpec: ActionSpec<z.output<typeof updateInput>, { id: string }> = {
  permission: "settings.branches.update",
  input: updateInput as unknown as z.ZodType<z.output<typeof updateInput>>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.branch.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    assertBranchInScope(ctx, before.id);
    await assertManagerIsMember(tx, ctx.tenantId, input.managerUserId);
    const after = await tx.branch.update({
      where: { id: input.id },
      data: { name: input.name, address: input.address ?? null, city: input.city ?? null, managerUserId: input.managerUserId ?? null },
    });
    await recordAudit(tx, ctx, { action: "branch.update", entity: "branch", entityId: after.id, before, after });
    return { id: after.id };
  },
};

export const archiveBranchSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "settings.branches.delete",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.branch.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    assertBranchInScope(ctx, before.id);
    const after = await tx.branch.update({ where: { id: input.id }, data: { active: false } });
    await recordAudit(tx, ctx, { action: "branch.archive", entity: "branch", entityId: after.id, before, after });
    return { id: after.id };
  },
};
