import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { madAmountSchema } from "@/lib/money";
import { percentSchema, quantitySchema } from "@/modules/sales/documents/schemas";
import { recordTicket } from "./record";

const optionalRef = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(60).optional());
const lineInput = z.object({ productId: z.uuid(), quantity: quantitySchema, discountPercent: percentSchema });

export const ticketInput = z.object({
  id: z.uuid(),
  sessionId: z.uuid({ message: "errors.required" }),
  lines: z.array(lineInput).min(1, { message: "errors.pos_empty_ticket" }).max(200),
  cashAmount: madAmountSchema(),
  cardAmount: madAmountSchema(),
  cashReceived: madAmountSchema(),
  cardReference: optionalRef,
});
type TicketInput = z.output<typeof ticketInput>;

/** Online sale (any register): the server numbers the ticket and prices it from the catalogue. */
export const createTicketSpec: ActionSpec<TicketInput, { id: string; number: string; replayed: boolean }> = {
  permission: "pos.tickets.create", module: "cash", input: ticketInput as unknown as z.ZodType<TicketInput>,
  audit: { action: "pos.ticket_create", entity: "pos_ticket" },
  handler: ({ ctx, input, tx }) => recordTicket(tx, ctx, { ...input, soldAt: new Date() }),
};
