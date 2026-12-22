import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isUniqueViolation } from "@/platform/db/errors";
import { codeSchema, idSchema } from "@/modules/settings/shared";

const name = z.string().trim().min(2, { message: "errors.required" }).max(120);
const createInput = z.object({ code: codeSchema, name });
const updateInput = z.object({ id: z.uuid(), name });

export type CategoryRow = { id: string; code: string; name: string; active: boolean };

const taken = () => new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });

export const listCategoriesSpec: ActionSpec<Record<string, never>, CategoryRow[]> = {
  permission: "catalog.categories.view",
  module: "catalog",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) =>
    tx.productCategory.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, code: true, name: true, active: true } }),
};

export const createCategorySpec: ActionSpec<z.output<typeof createInput>, { id: string }> = {
  permission: "catalog.categories.create",
  module: "catalog",
  input: createInput as unknown as z.ZodType<z.output<typeof createInput>>,
  handler: async ({ ctx, input, tx }) => {
    if (await tx.productCategory.findFirst({ where: { code: input.code }, select: { id: true } })) throw taken();
    try {
      const c = await tx.productCategory.create({ data: { tenantId: ctx.tenantId, code: input.code, name: input.name } });
      await recordAudit(tx, ctx, { action: "category.create", entity: "product_category", entityId: c.id, after: c });
      return { id: c.id };
    } catch (e) {
      if (isUniqueViolation(e)) throw taken();
      throw e;
    }
  },
};

export const updateCategorySpec: ActionSpec<z.output<typeof updateInput>, { id: string }> = {
  permission: "catalog.categories.update",
  module: "catalog",
  input: updateInput as unknown as z.ZodType<z.output<typeof updateInput>>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.productCategory.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.productCategory.update({ where: { id: input.id }, data: { name: input.name } });
    await recordAudit(tx, ctx, { action: "category.update", entity: "product_category", entityId: input.id, before, after });
    return { id: input.id };
  },
};

const setActive = (active: boolean, action: string): ActionSpec<z.infer<typeof idSchema>, { id: string }> => ({
  permission: "catalog.categories.delete",
  module: "catalog",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.productCategory.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.productCategory.update({ where: { id: input.id }, data: { active } });
    await recordAudit(tx, ctx, { action, entity: "product_category", entityId: input.id, before, after });
    return { id: input.id };
  },
});

export const archiveCategorySpec = setActive(false, "category.archive");
export const restoreCategorySpec = setActive(true, "category.restore");
