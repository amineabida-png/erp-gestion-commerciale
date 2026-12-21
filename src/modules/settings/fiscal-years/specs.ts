import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isConstraintViolation, isUniqueViolation } from "@/platform/db/errors";
import { seedDefaultSequences } from "@/platform/sequences/sequences";
import { idSchema } from "../shared";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "errors.date_format" }).transform((s) => new Date(`${s}T00:00:00Z`));

const createInput = z
  .object({
    code: z.string().trim().min(2).max(20),
    startDate: isoDate,
    endDate: isoDate,
  })
  .refine((v) => v.endDate > v.startDate, { path: ["endDate"], message: "errors.endBeforeStart" })
  .refine((v) => v.endDate.getTime() - v.startDate.getTime() <= 731 * 86_400_000, { path: ["endDate"], message: "errors.fiscalYearTooLong" });

export const listFiscalYearsSpec: ActionSpec<Record<string, never>, { id: string; code: string; startDate: Date; endDate: Date; status: "OPEN" | "CLOSED" }[]> = {
  permission: "settings.fiscal_years.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) =>
    tx.fiscalYear.findMany({ orderBy: { startDate: "desc" }, select: { id: true, code: true, startDate: true, endDate: true, status: true } }),
};

export const createFiscalYearSpec: ActionSpec<z.output<typeof createInput>, { id: string }> = {
  permission: "settings.fiscal_years.create",
  input: createInput as unknown as z.ZodType<z.output<typeof createInput>>,
  handler: async ({ ctx, input, tx }) => {
    const overlap = await tx.fiscalYear.findFirst({ where: { startDate: { lte: input.endDate }, endDate: { gte: input.startDate } } });
    if (overlap) throw new ActionError("CONFLICT", "errors.fiscalYearOverlap");
    try {
      const fy = await tx.fiscalYear.create({ data: { tenantId: ctx.tenantId, code: input.code, startDate: input.startDate, endDate: input.endDate } });
      await seedDefaultSequences(tx, ctx.tenantId, fy.id);
      await recordAudit(tx, ctx, { action: "fiscal_year.create", entity: "fiscal_year", entityId: fy.id, after: fy });
      return { id: fy.id };
    } catch (e) {
      if (isConstraintViolation(e, "fiscal_year_no_overlap")) throw new ActionError("CONFLICT", "errors.fiscalYearOverlap");
      if (isUniqueViolation(e)) throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
      throw e;
    }
  },
};

export const closeFiscalYearSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "settings.fiscal_years.validate",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const fy = await tx.fiscalYear.findUnique({ where: { id: input.id } });
    if (!fy) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (fy.status === "CLOSED") throw new ActionError("CONFLICT", "errors.fiscalYearClosed");
    const earlierOpen = await tx.fiscalYear.findFirst({ where: { status: "OPEN", startDate: { lt: fy.startDate } } });
    if (earlierOpen) throw new ActionError("CONFLICT", "errors.fiscalYearEarlierOpen");
    const after = await tx.fiscalYear.update({ where: { id: fy.id }, data: { status: "CLOSED" } });
    await recordAudit(tx, ctx, { action: "fiscal_year.close", entity: "fiscal_year", entityId: fy.id, before: fy, after });
    return { id: fy.id };
  },
};
