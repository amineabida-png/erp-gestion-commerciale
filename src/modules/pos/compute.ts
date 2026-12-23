import Decimal from "decimal.js";
import { ActionError } from "@/platform/actions/errors";
import { cashStamp } from "@/modules/sales/payments/stamp";

export type TicketPaymentInput = { totalTtc: string; cashAmount: string; cardAmount: string; cashReceived: string; stampRatePercent: string | null };
export type TicketPayment = { stampAmount: string; cashDue: string; changeGiven: string };

/**
 * Payment of a till ticket, shared by the server (authoritative) and the sales screen (live preview, offline ticket).
 * Cash part + card part = ticket TTC. The cash stamp (CGI art. 252-I-B) applies to the cash part only and is paid on
 * top (null rate: the company declared an exemption). Change = cash received − (cash part + stamp).
 */
export function computeTicketPayment(i: TicketPaymentInput): TicketPayment {
  const cash = new Decimal(i.cashAmount || "0");
  const card = new Decimal(i.cardAmount || "0");
  const received = new Decimal(i.cashReceived || "0");
  if (cash.isNeg() || card.isNeg() || received.isNeg()) throw new ActionError("VALIDATION", "errors.amount_positive");
  if (!cash.plus(card).equals(i.totalTtc)) throw new ActionError("VALIDATION", "errors.pos_payment_mismatch");
  const stamp = i.stampRatePercent && cash.gt(0) ? new Decimal(cashStamp(cash, i.stampRatePercent)) : new Decimal(0);
  const due = cash.plus(stamp);
  if (received.lt(due)) throw new ActionError("VALIDATION", "errors.pos_cash_received_short");
  return { stampAmount: stamp.toFixed(2), cashDue: due.toFixed(2), changeGiven: (cash.gt(0) ? received.minus(due) : new Decimal(0)).toFixed(2) };
}
