import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { validateFormat } from "@/platform/sequences/format";

const updateInput = z.object({
  id: z.uuid(),
  format: z.string().trim().refine(validateFormat, { message: "errors.sequence_format" }),
});

export const listSequencesSpec: ActionSpec<{ fiscalYearId: string }, { id: string; docType: string; format: string; nextValue: number; branchId: string | null }[]> = {
  permission: "settings.sequences.view",
  input: z.object({ fiscalYearId: z.uuid() }),
  handler: async ({ input, tx }) =>
    tx.documentSequence.findMany({
      where: { fiscalYearId: input.fiscalYearId },
      orderBy: [{ docType: "asc" }],
      select: { id: true, docType: true, format: true, nextValue: true, branchId: true },
    }),
};

export const updateSequenceFormatSpec: ActionSpec<z.infer<typeof updateInput>, { id: string }> = {
  permission: "settings.sequences.update",
  input: updateInput,
  handler: async ({ ctx, input, tx }) => {
    const rows = await tx.$queryRaw<{ id: string; next_value: number; format: string }[]>`
      SELECT id, next_value, format FROM document_sequence WHERE id = ${input.id}::uuid FOR UPDATE`;
    const seq = rows[0];
    if (!seq) throw new ActionError("NOT_FOUND", "errors.notFound");
    // Changing the format of a series already in use would break numbering continuity.
    if (seq.next_value > 1) throw new ActionError("CONFLICT", "errors.sequenceInUse");
    await tx.documentSequence.update({ where: { id: input.id }, data: { format: input.format } });
    await recordAudit(tx, ctx, { action: "sequence.update", entity: "document_sequence", entityId: input.id, before: { format: seq.format }, after: { format: input.format } });
    return { id: input.id };
  },
};
