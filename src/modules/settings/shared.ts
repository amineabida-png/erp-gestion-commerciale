import { z } from "zod";

export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z0-9_-]{2,10}$/, { message: "errors.code_format" }));

export const idSchema = z.object({ id: z.uuid() });

export const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());
