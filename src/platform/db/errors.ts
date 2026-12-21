import { Prisma } from "@/generated/prisma/client";

/** True for a unique-constraint violation (Prisma P2002 / PostgreSQL 23505). */
export function isUniqueViolation(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return true;
  return /23505|unique constraint/i.test(String((e as Error)?.message ?? ""));
}

/** True when the error mentions the given constraint name (exclusion/check constraints). */
export function isConstraintViolation(e: unknown, constraint: string): boolean {
  return String((e as Error)?.message ?? "").includes(constraint) || JSON.stringify(e ?? {}).includes(constraint);
}
