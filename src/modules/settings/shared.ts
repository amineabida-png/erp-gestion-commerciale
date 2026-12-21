import { z } from "zod";
import { ActionError } from "@/platform/actions/errors";

export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z0-9_-]{2,10}$/, { message: "errors.code_format" }));

export const idSchema = z.object({ id: z.uuid() });

export const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());

/** Branch-scoped members only act on their own branches; a central item (no branch) is outside a limited scope. */
export function assertBranchInScope(ctx: { branchScope: "ALL" | string[] }, branchId: string | null | undefined) {
  if (ctx.branchScope === "ALL") return;
  if (!branchId || !ctx.branchScope.includes(branchId)) throw new ActionError("FORBIDDEN", "errors.forbidden");
}
