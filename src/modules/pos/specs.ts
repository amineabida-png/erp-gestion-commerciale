import { z } from "zod";
import { effectiveTermDays } from "@/modules/payment-terms/terms";
import type { ActionSpec } from "@/platform/actions/define-action";
import { madAmountSchema } from "@/lib/money";
import { percentSchema, quantitySchema } from "@/modules/sales/documents/schemas";
import Decimal from "decimal.js";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { casablancaToday, getApplicableVatRates, getCashStampRule } from "@/platform/fiscal/rates";
import { nextNumber, SequenceNotFoundError } from "@/platform/sequences/sequences";
import { expectedCash, lockOpenSession } from "@/modules/cash/specs";
import { applyMove } from "@/modules/inventory/stock";
import { postPosTicketCancel } from "@/modules/accounting/posting";
import { assertCustomer } from "@/modules/sales/documents/specs";
import { sellerSnapshot, type SellerSnapshot } from "@/modules/sales/documents/seller";
import { peekNextSeq, recordTicket } from "./record";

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
  handler: async ({ ctx, input, tx }) => {
    // No card for now (owner's decision of 24/12/2026, no CMI contract). A replay of a ticket already recorded is
    // still answered; offline tickets synced later are accepted as sold (syncTicketSpec).
    if (new Decimal(input.cardAmount || 0).gt(0) && !(await tx.posTicket.findUnique({ where: { id: input.id }, select: { id: true } }))) {
      throw new ActionError("VALIDATION", "errors.payment_card_disabled");
    }
    return recordTicket(tx, ctx, { ...input, soldAt: new Date() });
  },
};

// ── Annulation ──
const cancelInput = z.object({ id: z.uuid(), reason: z.string().trim().min(3, { message: "errors.reason_required" }).max(200) });
/**
 * Cancels a ticket (online only): the cash part and its stamp go back out of the register's open session, the stock
 * comes back at the value it left with, the entry is reversed on the day of the cancellation.
 */
export const cancelTicketSpec: ActionSpec<z.infer<typeof cancelInput>, { id: string }> = {
  permission: "pos.tickets.cancel", module: "cash", input: cancelInput,
  handler: async ({ ctx, input, tx }) => {
    await tx.$queryRaw`SELECT id FROM pos_ticket WHERE id = ${input.id}::uuid FOR UPDATE`;
    const t = await tx.posTicket.findUnique({ where: { id: input.id }, include: { invoice: { select: { id: true } } } });
    if (!t) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (t.status === "CANCELLED") throw new ActionError("CONFLICT", "errors.pos_already_cancelled");
    if (t.invoice) throw new ActionError("CONFLICT", "errors.pos_ticket_invoiced");
    const refund = new Decimal(t.cashAmount.toString()).plus(t.stampAmount.toString());
    if (refund.gt(0)) {
      const open = await tx.cashSession.findFirst({ where: { registerId: t.registerId, status: "OPEN" }, select: { id: true } });
      if (!open) throw new ActionError("CONFLICT", "errors.pos_no_open_session");
      await lockOpenSession(tx, open.id);
      if ((await expectedCash(tx, open.id)).lessThan(refund)) throw new ActionError("CONFLICT", "errors.cash_insufficient");
      await tx.cashMovement.create({ data: { tenantId: ctx.tenantId, sessionId: open.id, kind: "POS_REFUND", amount: refund.toFixed(2), label: `Annulation ticket ${t.number}`, posTicketId: t.id, createdById: ctx.membershipId || null } });
    }
    const today = casablancaToday();
    const outs = await tx.stockMove.findMany({ where: { posTicketId: t.id, kind: "POS_SALE" }, orderBy: [{ productId: "asc" }, { lotId: "asc" }] });
    for (const o of outs) {
      await applyMove(tx, ctx, { productId: o.productId, warehouseId: o.warehouseId, kind: "POS_CANCEL", quantity: o.quantity.toString(), value: o.value.toString(), date: today, label: `Annulation ticket ${t.number}`, posTicketId: t.id, lotId: o.lotId });
    }
    await tx.posTicket.update({ where: { id: t.id }, data: { status: "CANCELLED", cancelReason: input.reason, cancelledAt: new Date(), cancelledById: ctx.membershipId || null } });
    await postPosTicketCancel(tx, ctx.tenantId, t.id, today);
    await recordAudit(tx, ctx, { action: "pos.ticket_cancel", entity: "pos_ticket", entityId: t.id, after: { number: t.number, reason: input.reason } });
    return { id: t.id };
  },
};

// ── Facture sur demande ──
const invoiceInput = z.object({ id: z.uuid(), customerId: z.uuid({ message: "errors.required" }) });
const paymentModeOf = (cash: Decimal, card: Decimal) => (cash.gt(0) && card.gt(0) ? "ESPECES_CARTE" : card.gt(0) ? "CARTE" : "ESPECES");

/**
 * Invoice requested by the customer for a ticket: validated FA invoice with the ticket's lines and totals, paid by the
 * ticket (no balance due) and without a sales entry of its own (the ticket's entry already booked the sale).
 */
export const invoiceTicketSpec: ActionSpec<z.infer<typeof invoiceInput>, { invoiceId: string; number: string }> = {
  permission: "pos.tickets.invoice", module: "cash", input: invoiceInput,
  handler: async ({ ctx, input, tx }) => {
    await tx.$queryRaw`SELECT id FROM pos_ticket WHERE id = ${input.id}::uuid FOR UPDATE`;
    const t = await tx.posTicket.findUnique({ where: { id: input.id }, include: { lines: { orderBy: { position: "asc" } }, vatTotals: true, invoice: { select: { id: true } } } });
    if (!t) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (t.status === "CANCELLED") throw new ActionError("CONFLICT", "errors.pos_ticket_cancelled");
    if (t.invoice) throw new ActionError("CONFLICT", "errors.pos_already_invoiced");
    await assertCustomer(tx, input.customerId);
    const c = await tx.customer.findUniqueOrThrow({ where: { id: input.customerId } });
    if (c.kind === "COMPANY" && !c.ice) throw new ActionError("CONFLICT", "errors.customer_ice_required");
    const seller = await sellerSnapshot(tx, ctx.tenantId);
    if (!seller?.legalName || !seller.ice || !seller.ifNumber || !seller.tpNumber) throw new ActionError("CONFLICT", "errors.seller_profile_incomplete");
    const date = casablancaToday(t.soldAt);
    const d = await tx.salesDocument.create({
      data: {
        tenantId: ctx.tenantId, type: "INVOICE", status: "DRAFT", customerId: c.id, date, dueDate: date,
        paymentMode: paymentModeOf(new Decimal(t.cashAmount.toString()), new Decimal(t.cardAmount.toString())),
        notes: `Ticket de caisse ${t.number}`, totalHt: t.totalHt, totalVat: t.totalVat, totalTtc: t.totalTtc, createdById: ctx.membershipId || null,
      },
      select: { id: true },
    });
    await tx.salesDocumentLine.createMany({
      data: t.lines.map((l) => ({
        tenantId: ctx.tenantId, documentId: d.id, position: l.position, productId: l.productId, description: l.description, unit: l.unit, quantity: l.quantity,
        unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent, vatCode: l.vatCode, vatRate: l.vatRate, vatExemptionReason: l.vatExemptionReason, lineHt: l.lineHt,
      })),
    });
    await tx.salesDocumentVatTotal.createMany({ data: t.vatTotals.map((v) => ({ tenantId: ctx.tenantId, documentId: d.id, vatCode: v.vatCode, vatRate: v.vatRate, baseHt: v.baseHt, vatAmount: v.vatAmount })) });
    let number: string;
    try {
      number = await nextNumber(tx, { docType: "INVOICE", fiscalYearId: t.fiscalYearId, branchId: null, date });
    } catch (e) {
      if (e instanceof SequenceNotFoundError) throw new ActionError("CONFLICT", "errors.sequence_missing");
      throw e;
    }
    await tx.salesDocument.update({
      where: { id: d.id },
      data: {
        status: "VALIDATED", number, validatedAt: new Date(), validatedById: ctx.membershipId || null, posTicketId: t.id, sellerSnapshot: seller,
        customerSnapshot: {
          code: c.code, kind: c.kind, name: c.name, tradeName: c.tradeName, ice: c.ice, ifNumber: c.ifNumber, rcNumber: c.rcNumber, rcCity: c.rcCity,
          billingAddress: c.billingAddress, billingCity: c.billingCity, deliveryAddress: c.deliveryAddress, deliveryCity: c.deliveryCity, paymentTermDays: effectiveTermDays(c),
        },
      },
    });
    await recordAudit(tx, ctx, { action: "pos.ticket_invoice", entity: "pos_ticket", entityId: t.id, after: { ticket: t.number, invoice: number } });
    return { invoiceId: d.id, number };
  },
};

// ── Consultation ──
const money = (v: { toString(): string }) => new Decimal(v.toString()).toFixed(2);
export const TICKETS_PAGE_SIZE = 25;
const optUuid = z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional());
const optDate = z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().optional());
const listInput = z.object({ registerId: optUuid, from: optDate, to: optDate, page: z.coerce.number().int().min(1).default(1) });
export type TicketRow = { id: string; number: string; soldAt: Date; registerCode: string; totalTtc: string; cashAmount: string; cardAmount: string; status: "VALIDATED" | "CANCELLED"; offline: boolean; invoiceNumber: string | null };

export const listTicketsSpec: ActionSpec<z.output<typeof listInput>, { total: number; pageSize: number; rows: TicketRow[] }> = {
  permission: "pos.tickets.view", module: "cash", input: listInput as unknown as z.ZodType<z.output<typeof listInput>>,
  handler: async ({ input, tx }) => {
    // Calendar days in Casablanca (UTC+1 all year since 2018, except during Ramadan: a 1-hour margin is harmless here).
    const where = {
      ...(input.registerId ? { registerId: input.registerId } : {}),
      ...(input.from || input.to ? { soldAt: { ...(input.from ? { gte: new Date(`${input.from}T00:00:00+01:00`) } : {}), ...(input.to ? { lt: new Date(new Date(`${input.to}T00:00:00+01:00`).getTime() + 86_400_000) } : {}) } } : {}),
    };
    const total = await tx.posTicket.count({ where });
    const rows = await tx.posTicket.findMany({ where, orderBy: [{ soldAt: "desc" }, { seq: "desc" }], skip: (input.page - 1) * TICKETS_PAGE_SIZE, take: TICKETS_PAGE_SIZE, include: { register: { select: { code: true } }, invoice: { select: { number: true } } } });
    return {
      total, pageSize: TICKETS_PAGE_SIZE,
      rows: rows.map((t) => ({ id: t.id, number: t.number, soldAt: t.soldAt, registerCode: t.register.code, totalTtc: money(t.totalTtc), cashAmount: money(t.cashAmount), cardAmount: money(t.cardAmount), status: t.status, offline: t.offline, invoiceNumber: t.invoice?.number ?? null })),
    };
  },
};

export type TicketDetail = {
  id: string; number: string; soldAt: Date; status: "VALIDATED" | "CANCELLED"; offline: boolean;
  register: { id: string; code: string; name: string }; sessionId: string; seller: SellerSnapshot | null;
  lines: { id: string; reference: string; description: string; unit: string; quantity: string; unitPriceHt: string; discountPercent: string; vatRate: string; lineHt: string; stockShortage: string }[];
  vat: { vatCode: string; vatRate: string; baseHt: string; vatAmount: string }[];
  totalHt: string; totalVat: string; totalTtc: string; cashAmount: string; cardAmount: string; stampAmount: string; stampRuleStatus: string | null; cashReceived: string; changeGiven: string; cardReference: string | null;
  cancelReason: string | null; cancelledAt: Date | null; invoice: { id: string; number: string | null } | null;
};
export const getTicketSpec: ActionSpec<{ id: string }, TicketDetail> = {
  permission: "pos.tickets.view", module: "cash", input: z.object({ id: z.uuid() }),
  handler: async ({ input, tx }) => {
    const t = await tx.posTicket.findUnique({ where: { id: input.id }, include: { register: true, lines: { orderBy: { position: "asc" } }, vatTotals: { orderBy: { vatRate: "desc" } }, invoice: { select: { id: true, number: true } } } });
    if (!t) throw new ActionError("NOT_FOUND", "errors.notFound");
    return {
      id: t.id, number: t.number, soldAt: t.soldAt, status: t.status, offline: t.offline, register: { id: t.register.id, code: t.register.code, name: t.register.name }, sessionId: t.sessionId,
      seller: (t.sellerSnapshot && typeof t.sellerSnapshot === "object" && "legalName" in t.sellerSnapshot ? t.sellerSnapshot : null) as SellerSnapshot | null,
      lines: t.lines.map((l) => ({ id: l.id, reference: l.reference, description: l.description, unit: l.unit, quantity: l.quantity.toFixed(3), unitPriceHt: money(l.unitPriceHt), discountPercent: l.discountPercent.toFixed(2), vatRate: l.vatRate.toFixed(2), lineHt: money(l.lineHt), stockShortage: l.stockShortage.toFixed(3) })),
      vat: t.vatTotals.map((v) => ({ vatCode: v.vatCode, vatRate: v.vatRate.toFixed(2), baseHt: money(v.baseHt), vatAmount: money(v.vatAmount) })),
      totalHt: money(t.totalHt), totalVat: money(t.totalVat), totalTtc: money(t.totalTtc), cashAmount: money(t.cashAmount), cardAmount: money(t.cardAmount), stampAmount: money(t.stampAmount),
      stampRuleStatus: t.stampRuleStatus, cashReceived: money(t.cashReceived), changeGiven: money(t.changeGiven), cardReference: t.cardReference,
      cancelReason: t.cancelReason, cancelledAt: t.cancelledAt, invoice: t.invoice,
    };
  },
};

// ── Manques de stock (ventes au-delà du stock enregistré) ──
export type ShortageRow = { lineId: string; ticketId: string; ticketNumber: string; soldAt: Date; reference: string; description: string; shortage: string };
export const listStockShortagesSpec: ActionSpec<Record<string, never>, ShortageRow[]> = {
  permission: "inventory.stock.view", module: "inventory", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const rows = await tx.posTicketLine.findMany({ where: { stockShortage: { gt: 0 }, shortageResolvedAt: null, ticket: { status: "VALIDATED" } }, include: { ticket: { select: { number: true, soldAt: true } } }, orderBy: [{ ticket: { soldAt: "asc" } }, { position: "asc" }], take: 500 });
    return rows.map((l) => ({ lineId: l.id, ticketId: l.ticketId, ticketNumber: l.ticket.number, soldAt: l.ticket.soldAt, reference: l.reference, description: l.description, shortage: l.stockShortage.toFixed(3) }));
  },
};

export const resolveShortageSpec: ActionSpec<{ lineId: string }, { id: string }> = {
  permission: "inventory.stock.update", module: "inventory", input: z.object({ lineId: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const l = await tx.posTicketLine.findUnique({ where: { id: input.lineId } });
    if (!l || l.shortageResolvedAt || l.stockShortage.lte(0)) throw new ActionError("NOT_FOUND", "errors.notFound");
    await tx.posTicketLine.update({ where: { id: l.id }, data: { shortageResolvedAt: new Date(), shortageResolvedById: ctx.membershipId || null } });
    await recordAudit(tx, ctx, { action: "pos.shortage_resolve", entity: "pos_ticket_line", entityId: l.id, after: { reference: l.reference, shortage: l.stockShortage.toFixed(3) } });
    return { id: l.id };
  },
};

// ── Poste de vente (caisse hors connexion autorisée) ──
export type PosProduct = { id: string; reference: string; name: string; barcode: string | null; unit: string; kind: "STOCK" | "SERVICE"; salePriceHt: string; vatCode: string; vatRate: string; priceTtc: string };
export type PosBootstrap = {
  register: { id: string; code: string; name: string; offlineAllowed: boolean };
  session: { id: string; openedAt: Date } | null;
  /** Next number of the register's series for an offline-capable register (the device numbers from it); else null. */
  nextSeq: number | null;
  fiscalYear: { id: string; year: number } | null;
  products: PosProduct[];
  stamp: { ratePercent: string | null; status: string | null };
  seller: SellerSnapshot | null;
};

const bootstrapInput = z.object({ registerId: z.uuid({ message: "errors.required" }), deviceId: z.uuid() });
/**
 * Everything the sales screen needs, also kept on the device for offline sales: the register, its open session, the
 * active catalogue with prices and VAT in force, the cash stamp and the seller identity. For an offline-capable register
 * the open session is bound to the first device that loads it; another device is refused until a manager releases it.
 */
export const bootstrapPosSpec: ActionSpec<z.infer<typeof bootstrapInput>, PosBootstrap> = {
  permission: "pos.tickets.create", module: "cash", input: bootstrapInput,
  handler: async ({ ctx, input, tx }) => {
    const r = await tx.cashRegister.findUnique({ where: { id: input.registerId } });
    if (!r || !r.active) throw new ActionError("NOT_FOUND", "errors.notFound");
    const open = await tx.cashSession.findFirst({ where: { registerId: r.id, status: "OPEN" }, select: { id: true, openedAt: true, posDeviceId: true } });
    let nextSeq: number | null = null;
    const today = casablancaToday();
    if (open && r.offlineAllowed) {
      await tx.$queryRaw`SELECT id FROM cash_session WHERE id = ${open.id}::uuid FOR UPDATE`;
      const bound = await tx.cashSession.findUniqueOrThrow({ where: { id: open.id }, select: { posDeviceId: true } });
      if (bound.posDeviceId && bound.posDeviceId !== input.deviceId) throw new ActionError("CONFLICT", "errors.pos_device_mismatch");
      if (!bound.posDeviceId) {
        await tx.cashSession.update({ where: { id: open.id }, data: { posDeviceId: input.deviceId } });
        await recordAudit(tx, ctx, { action: "pos.device_bind", entity: "cash_session", entityId: open.id, after: { deviceId: input.deviceId } });
      }
      nextSeq = await peekNextSeq(tx, r.id, today);
    }
    const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: today }, endDate: { gte: today }, status: "OPEN" }, select: { id: true, startDate: true } });
    const rates = new Map((await getApplicableVatRates(tx, today)).map((v) => [v.code, v.ratePercent]));
    const products = (await tx.product.findMany({ where: { active: true }, orderBy: { name: "asc" }, take: 5000 }))
      .filter((p) => rates.has(p.vatCode))
      .map((p) => {
        const vatRate = rates.get(p.vatCode)!;
        const ht = new Decimal(p.salePriceHt.toString());
        return { id: p.id, reference: p.reference, name: p.name, barcode: p.barcode, unit: p.unit, kind: p.kind, salePriceHt: ht.toFixed(2), vatCode: p.vatCode, vatRate, priceTtc: ht.plus(ht.times(vatRate).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)).toFixed(2) };
      });
    const settings = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { cashStampExemption: true } });
    const rule = settings?.cashStampExemption ? null : await getCashStampRule(tx, today);
    return {
      register: { id: r.id, code: r.code, name: r.name, offlineAllowed: r.offlineAllowed },
      session: open ? { id: open.id, openedAt: open.openedAt } : null,
      nextSeq, fiscalYear: fy ? { id: fy.id, year: fy.startDate.getUTCFullYear() } : null, products,
      stamp: { ratePercent: rule?.ratePercent ?? null, status: rule?.status ?? null },
      seller: await sellerSnapshot(tx, ctx.tenantId),
    };
  },
};

const deviceLine = lineInput.extend({ unitPriceHt: madAmountSchema(), vatCode: z.string().trim().min(1).max(40), vatRate: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/) });
const syncInput = ticketInput.extend({
  lines: z.array(deviceLine).min(1, { message: "errors.pos_empty_ticket" }).max(200),
  soldAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
  deviceId: z.uuid(),
  seq: z.number().int().min(1),
});
type SyncInput = z.output<typeof syncInput>;

/**
 * Ticket sent by an offline-capable device (made online or offline): numbered by the device in order, priced as shown
 * on the device. A ticket already received is answered as such; a number out of order is refused with the expected one.
 */
export const syncTicketSpec: ActionSpec<SyncInput, { id: string; number: string; replayed: boolean }> = {
  permission: "pos.tickets.create", module: "cash", input: syncInput as unknown as z.ZodType<SyncInput>,
  audit: { action: "pos.ticket_sync", entity: "pos_ticket" },
  handler: async ({ ctx, input, tx }) => {
    const known = await tx.posTicket.findUnique({ where: { id: input.id }, select: { id: true, number: true } });
    if (known) return { ...known, replayed: true };
    const s = await tx.cashSession.findUnique({ where: { id: input.sessionId }, select: { openedAt: true } });
    if (!s) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (input.soldAt.getTime() < s.openedAt.getTime() - 60_000 || input.soldAt.getTime() > Date.now() + 5 * 60_000) throw new ActionError("VALIDATION", "errors.pos_sold_at_invalid");
    const { deviceId, seq, ...rest } = input;
    return recordTicket(tx, ctx, { ...rest, device: { deviceId, seq } });
  },
};

export const releaseDeviceSpec: ActionSpec<{ sessionId: string }, { id: string }> = {
  permission: "cash.sessions.update", module: "cash", input: z.object({ sessionId: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const s = await lockOpenSession(tx, input.sessionId);
    await tx.cashSession.update({ where: { id: s.id }, data: { posDeviceId: null } });
    await recordAudit(tx, ctx, { action: "pos.device_release", entity: "cash_session", entityId: s.id, before: { deviceId: s.posDeviceId } });
    return { id: s.id };
  },
};

export type PosRegister = { id: string; code: string; name: string; offlineAllowed: boolean; sessionId: string | null };
/** Registers the member can sell from (active ones; those without an open session are shown as closed). */
export const posRegistersSpec: ActionSpec<Record<string, never>, PosRegister[]> = {
  permission: "pos.tickets.create", module: "cash", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const regs = await tx.cashRegister.findMany({ where: { active: true }, orderBy: { code: "asc" }, include: { sessions: { where: { status: "OPEN" }, take: 1, select: { id: true } } } });
    return regs.map((r) => ({ id: r.id, code: r.code, name: r.name, offlineAllowed: r.offlineAllowed, sessionId: r.sessions[0]?.id ?? null }));
  },
};

/** Active customers a ticket can be invoiced to. */
export const invoiceCustomersSpec: ActionSpec<Record<string, never>, { id: string; code: string; name: string }[]> = {
  permission: "pos.tickets.invoice", module: "cash", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: ({ tx }) => tx.customer.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { name: "asc" }, take: 2000 }),
};
