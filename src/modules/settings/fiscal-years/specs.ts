import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isConstraintViolation, isUniqueViolation } from "@/platform/db/errors";
import { seedDefaultSequences } from "@/platform/sequences/sequences";
import { idSchema } from "../shared";
import { closeFiscalYear, reopenFiscalYear } from "@/modules/accounting/closing";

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

/** Clôture : verrouillage et à-nouveaux dans l'exercice suivant (créé s'il n'existe pas), voir accounting/closing. */
export const closeFiscalYearSpec: ActionSpec<z.infer<typeof idSchema>, { id: string; result: string; openingNumber: string | null; nextFiscalYearId: string }> = {
  permission: "settings.fiscal_years.validate",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => closeFiscalYear(tx, ctx, input.id),
};

/** Réouverture d'un exercice clôturé : réservée à l'administrateur (droit settings.fiscal_years.cancel). */
export const reopenFiscalYearSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "settings.fiscal_years.cancel",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => reopenFiscalYear(tx, ctx, input.id),
};
