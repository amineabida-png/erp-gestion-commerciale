import type { Prisma } from "@/generated/prisma/client";

/**
 * Gapless platform numbering inside the caller's transaction: the sequence row stays locked
 * until commit, a rolled-back transaction releases its number (same design as nextNumber).
 */
export async function nextPlatformNumber(tx: Prisma.TransactionClient, kind: "INVOICE" | "CREDIT", year: number): Promise<string> {
  const key = `${kind}-${year}`;
  await tx.$executeRaw`INSERT INTO platform_sequence (key, next_value) VALUES (${key}, 1) ON CONFLICT (key) DO NOTHING`;
  const rows = await tx.$queryRaw<{ next_value: number }[]>`SELECT next_value FROM platform_sequence WHERE key = ${key} FOR UPDATE`;
  const n = rows[0].next_value;
  await tx.$executeRaw`UPDATE platform_sequence SET next_value = next_value + 1 WHERE key = ${key}`;
  return `${kind === "INVOICE" ? "ABO" : "AV-ABO"}-${year}-${String(n).padStart(5, "0")}`;
}
