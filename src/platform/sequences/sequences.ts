import type { Tx } from "@/platform/db/tenant";
import { DEFAULT_SEQUENCE_FORMATS, DOC_TYPES, formatNumber, type DocType } from "./format";

export class SequenceNotFoundError extends Error {
  constructor(docType: string) {
    super(`Aucune séquence configurée pour ${docType}`);
  }
}

/**
 * Allocates the next number inside the caller's transaction. The sequence row is locked
 * (SELECT … FOR UPDATE) until commit, so concurrent callers queue and a rolled-back
 * transaction releases its number: no gaps, no duplicates.
 */
export async function nextNumber(
  tx: Tx,
  args: { docType: DocType; fiscalYearId: string; branchId?: string | null; date: Date },
): Promise<string> {
  const branchKey = args.branchId ?? "";
  const rows = await tx.$queryRaw<{ id: string; format: string; next_value: number }[]>`
    SELECT id, format, next_value FROM document_sequence
    WHERE doc_type = ${args.docType} AND fiscal_year_id = ${args.fiscalYearId}::uuid AND branch_key = ${branchKey}
    FOR UPDATE`;
  const seq = rows[0];
  if (!seq) throw new SequenceNotFoundError(args.docType);

  await tx.$executeRaw`UPDATE document_sequence SET next_value = next_value + 1, updated_at = now() WHERE id = ${seq.id}::uuid`;

  let branchCode: string | undefined;
  if (args.branchId) {
    const branch = await tx.branch.findUniqueOrThrow({ where: { id: args.branchId }, select: { code: true } });
    branchCode = branch.code;
  }
  return formatNumber(seq.format, { seq: seq.next_value, date: args.date, branchCode });
}

/** Creates one tenant-wide sequence per document type for a fiscal year. */
export async function seedDefaultSequences(tx: Tx, tenantId: string, fiscalYearId: string): Promise<void> {
  await tx.documentSequence.createMany({
    data: DOC_TYPES.map((docType) => ({
      tenantId, docType, fiscalYearId, branchKey: "", format: DEFAULT_SEQUENCE_FORMATS[docType],
    })),
    skipDuplicates: true,
  });
}
