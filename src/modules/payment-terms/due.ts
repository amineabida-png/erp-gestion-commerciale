import type { Tx } from "@/platform/db/tenant";
import { effectiveTermDays, type TermState } from "./terms";
import { dueDateFrom, termStart } from "./law";
import { paymentLawSetting } from "./settings";

export type InvoiceTerm = { deliveryDate: Date | null; termStart: Date; dueDate: Date; termDays: number };

/**
 * Due date of an invoice at validation (loi 69-21, art. 78-2). The delivery date is the one entered on the invoice,
 * else the date of the delivery note or receipt it comes from. The term is the party's effective term, never above
 * the company's ceiling (120 days, or the declared sector decree): a ceiling lowered later still applies.
 */
export async function invoiceTerm(tx: Tx, tenantId: string, i: {
  invoiceDate: Date; deliveryDate: Date | null; sourceDeliveryDate: Date | null;
  party: Pick<TermState, "paymentTermDays" | "paymentTermMode" | "paymentTermStatus"> & { periodicBilling: boolean; isPublicEntity?: boolean };
  serviceVerifiedAt?: Date | null;
}): Promise<InvoiceTerm> {
  const { maxConventionDays } = await paymentLawSetting(tx, tenantId);
  const termDays = Math.min(effectiveTermDays(i.party), maxConventionDays);
  const deliveryDate = i.deliveryDate ?? i.sourceDeliveryDate;
  const start = termStart({
    invoiceDate: i.invoiceDate, deliveryDate, periodic: i.party.periodicBilling,
    publicEntity: i.party.isPublicEntity ?? false, serviceVerifiedAt: i.serviceVerifiedAt ?? null,
  });
  return { deliveryDate, termStart: start, dueDate: dueDateFrom(start, termDays), termDays };
}
