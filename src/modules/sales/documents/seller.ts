import type { Tx } from "@/platform/db/tenant";

export type SellerSnapshot = {
  legalName: string; tradeName: string | null; legalForm: string | null; ice: string | null; ifNumber: string | null;
  rcNumber: string | null; rcCity: string | null; tpNumber: string | null; cnssNumber: string | null; capitalMad: string | null;
  address: string | null; city: string | null; phone: string | null; email: string | null;
  bankName?: string | null; rib?: string | null; ticketFooter?: string | null;
};

/** Company identity frozen on a validated document or a till ticket (CGI art. 145-III-1° et 2°, 145-III-b). */
export async function sellerSnapshot(tx: Tx, tenantId: string): Promise<SellerSnapshot | null> {
  const p = await tx.companyProfile.findUnique({ where: { tenantId } });
  if (!p) return null;
  return {
    legalName: p.legalName, tradeName: p.tradeName, legalForm: p.legalForm, ice: p.ice, ifNumber: p.ifNumber,
    rcNumber: p.rcNumber, rcCity: p.rcCity, tpNumber: p.tpNumber, cnssNumber: p.cnssNumber,
    capitalMad: p.capitalMad?.toFixed(2) ?? null, address: p.address, city: p.city, phone: p.phone, email: p.email,
    bankName: p.bankName, rib: p.rib, ticketFooter: p.ticketFooter,
  };
}
