import type { Tx } from "@/platform/db/tenant";

/** The company's own vouchers, read through RLS inside its tenant transaction. */
export async function listOwnVouchers(tx: Tx) {
  const rows = await tx.paymentVoucher.findMany({ orderBy: { createdAt: "desc" }, take: 60 });
  return rows.map((v) => ({
    id: v.id, number: v.number, reason: v.reason, clientName: v.clientName, planName: v.planName, period: v.period,
    amountMad: v.amountMad.toFixed(2), status: v.status, method: v.method, paidAt: v.paidAt, coveredUntil: v.coveredUntil, createdAt: v.createdAt,
  }));
}
