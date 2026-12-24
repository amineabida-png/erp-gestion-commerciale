import Decimal from "decimal.js";
import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday, getApplicableVatRates, getCashStampRule } from "@/platform/fiscal/rates";
import { computeTotals } from "@/modules/sales/totals";
import { lockOpenSession } from "@/modules/cash/specs";
import { availableLots, fefoSplit } from "@/modules/inventory/lots";
import { applyMove, trackedWarehouse } from "@/modules/inventory/stock";
import { postPosTicket } from "@/modules/accounting/posting";
import { sellerSnapshot } from "@/modules/sales/documents/seller";
import { ticketNumber } from "./number";
import { computeTicketPayment } from "./compute";

type Ctx = { tenantId: string; membershipId: string };

export type TicketLineInput = { productId: string; quantity: string; discountPercent: string };
/** Offline ticket line: the price and VAT shown on the device when the sale was made (downloaded catalogue). */
export type DeviceLineInput = TicketLineInput & { unitPriceHt: string; vatCode: string; vatRate: string };

export type RecordTicketInput = {
  id: string; sessionId: string; soldAt: Date;
  lines: (TicketLineInput | DeviceLineInput)[];
  cashAmount: string; cardAmount: string; cashReceived: string; cardReference?: string;
  /** Offline-capable register: the device numbers its tickets itself and sends them in order. */
  device?: { deviceId: string; seq: number };
};

export { ticketNumber };

async function fiscalYearAt(tx: Tx, day: Date) {
  const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: day }, endDate: { gte: day } }, select: { id: true, status: true, startDate: true } });
  if (!fy) throw new ActionError("CONFLICT", "errors.fiscal_year_missing");
  if (fy.status !== "OPEN") throw new ActionError("CONFLICT", "errors.fiscal_year_closed");
  return fy;
}

/** Locks the register's ticket series for the fiscal year (created on first use) and returns its next value. */
async function lockSequence(tx: Tx, tenantId: string, registerId: string, fiscalYearId: string): Promise<{ id: string; next: number }> {
  await tx.$executeRaw`INSERT INTO pos_ticket_sequence (tenant_id, register_id, fiscal_year_id) VALUES (${tenantId}::uuid, ${registerId}::uuid, ${fiscalYearId}::uuid) ON CONFLICT (register_id, fiscal_year_id) DO NOTHING`;
  const rows = await tx.$queryRaw<{ id: string; next_value: number }[]>`SELECT id, next_value FROM pos_ticket_sequence WHERE register_id = ${registerId}::uuid AND fiscal_year_id = ${fiscalYearId}::uuid FOR UPDATE`;
  return { id: rows[0].id, next: rows[0].next_value };
}

/** Next ticket number the register's series will give (read only; null without an open fiscal year). */
export async function peekNextSeq(tx: Tx, registerId: string, day: Date): Promise<number | null> {
  const fy = await tx.fiscalYear.findFirst({ where: { startDate: { lte: day }, endDate: { gte: day }, status: "OPEN" }, select: { id: true } });
  if (!fy) return null;
  const s = await tx.posTicketSequence.findUnique({ where: { registerId_fiscalYearId: { registerId, fiscalYearId: fy.id } }, select: { nextValue: true } });
  return s?.nextValue ?? 1;
}

/**
 * Records one till ticket in the caller's transaction: number, totals (same engine as invoices), payment and stamp,
 * stock exit (never refused: a shortage is noted on the line), cash movement and cash-journal entry.
 * A ticket id already recorded returns the recorded ticket (`replayed`): a resent ticket is never counted twice.
 */
export async function recordTicket(tx: Tx, ctx: Ctx, input: RecordTicketInput): Promise<{ id: string; number: string; replayed: boolean }> {
  // Serialises two sends of the same ticket; the second one then sees the first one's commit.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pos_ticket:${input.id}`}))`;
  const known = await tx.posTicket.findUnique({ where: { id: input.id }, select: { id: true, number: true } });
  if (known) return { ...known, replayed: true };

  const session = await tx.cashSession.findUnique({ where: { id: input.sessionId }, include: { register: true } });
  if (!session) throw new ActionError("NOT_FOUND", "errors.notFound");
  await lockOpenSession(tx, session.id);
  const register = session.register;
  if (input.device) {
    if (!register.offlineAllowed) throw new ActionError("CONFLICT", "errors.pos_offline_not_allowed");
    const bound = await tx.cashSession.findUniqueOrThrow({ where: { id: session.id }, select: { posDeviceId: true } });
    if (bound.posDeviceId !== input.device.deviceId) throw new ActionError("CONFLICT", "errors.pos_device_mismatch");
  }

  const day = casablancaToday(input.soldAt);
  const fy = await fiscalYearAt(tx, day);
  const seq = await lockSequence(tx, ctx.tenantId, register.id, fy.id);
  if (input.device && input.device.seq !== seq.next) {
    throw new ActionError("CONFLICT", "errors.pos_sequence_gap", { expected: [String(seq.next)] });
  }
  const number = ticketNumber(register.code, fy.startDate.getUTCFullYear(), seq.next);

  // Lines: product read through RLS; online the price and VAT always come from the product and the rules in force.
  const products = await tx.product.findMany({ where: { id: { in: [...new Set(input.lines.map((l) => l.productId))] } } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const rates = new Map((await getApplicableVatRates(tx, day)).map((r) => [r.code, r.ratePercent]));
  const lines = input.lines.map((l) => {
    const p = byId.get(l.productId);
    if (!p || (!p.active && !input.device)) throw new ActionError("CONFLICT", "errors.pos_product_unavailable");
    if ("unitPriceHt" in l && input.device) {
      // Price as shown on the device (a cashier may already discount), but never a VAT other than the product's code
      // at the rate in force on the sale day: the VAT collected must stay the declared one.
      const inForce = rates.get(p.vatCode);
      if (l.vatCode !== p.vatCode || inForce === undefined || !new Decimal(l.vatRate).eq(inForce)) throw new ActionError("CONFLICT", "errors.pos_vat_mismatch");
      return { ...l, vatRate: inForce, product: p };
    }
    const vatRate = rates.get(p.vatCode);
    if (vatRate === undefined) throw new ActionError("CONFLICT", "errors.vat_code_invalid");
    return { ...l, unitPriceHt: p.salePriceHt.toFixed(2), vatCode: p.vatCode, vatRate, product: p };
  });
  const totals = computeTotals(lines);

  let stampRate: string | null = null;
  let stampRuleStatus: string | null = null;
  if (new Decimal(input.cashAmount || 0).gt(0)) {
    const settings = await tx.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId }, select: { cashStampExemption: true } });
    if (!settings?.cashStampExemption) {
      const rule = await getCashStampRule(tx, day);
      if (!rule) throw new ActionError("CONFLICT", "errors.stamp_rule_missing");
      stampRate = rule.ratePercent;
      stampRuleStatus = rule.status;
    }
  }
  const pay = computeTicketPayment({ totalTtc: totals.totalTtc, cashAmount: input.cashAmount, cardAmount: input.cardAmount, cashReceived: input.cashReceived, stampRatePercent: stampRate });

  await tx.posTicketSequence.update({ where: { id: seq.id }, data: { nextValue: seq.next + 1 } });
  await tx.posTicket.create({
    data: {
      id: input.id, tenantId: ctx.tenantId, registerId: register.id, sessionId: session.id, fiscalYearId: fy.id, number, seq: seq.next,
      soldAt: input.soldAt, totalHt: totals.totalHt, totalVat: totals.totalVat, totalTtc: totals.totalTtc,
      cashAmount: new Decimal(input.cashAmount || 0).toFixed(2), cardAmount: new Decimal(input.cardAmount || 0).toFixed(2),
      stampAmount: pay.stampAmount, stampRate, stampRuleStatus, cashReceived: new Decimal(input.cashReceived || 0).toFixed(2), changeGiven: pay.changeGiven,
      cardReference: input.cardReference ?? null, offline: Boolean(input.device), deviceId: input.device?.deviceId ?? null,
      sellerSnapshot: (await sellerSnapshot(tx, ctx.tenantId)) ?? {}, createdById: ctx.membershipId || null,
    },
  });

  // Stock: stable product order (two tickets lock the levels in the same order); a shortage stays on the line.
  const warehouseId = await trackedWarehouse(tx, ctx.tenantId);
  const shortage = new Map<number, Decimal>();
  if (warehouseId) {
    const order = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.product.kind === "STOCK").sort((a, b) => a.l.productId.localeCompare(b.l.productId) || a.i - b.i);
    for (const { l, i } of order) {
      const base = { productId: l.productId, warehouseId, kind: "POS_SALE" as const, date: day, label: `Ticket ${number}`, posTicketId: input.id, clampToStock: true };
      if (l.product.tracking === "NONE") {
        const m = await applyMove(tx, ctx, { ...base, quantity: l.quantity });
        if (m.shortage.gt(0)) shortage.set(i, m.shortage);
        continue;
      }
      // Product tracked by lot: FEFO over the lots in stock; what they do not cover stays as the line's shortage.
      const split = fefoSplit(await availableLots(tx, l.productId, warehouseId), l.quantity);
      let missing = split.shortage;
      for (const a of split.allocations) missing = missing.plus((await applyMove(tx, ctx, { ...base, quantity: a.quantity, lotId: a.lotId })).shortage);
      if (missing.gt(0)) shortage.set(i, missing);
    }
  }
  await tx.posTicketLine.createMany({
    data: lines.map((l, i) => ({
      tenantId: ctx.tenantId, ticketId: input.id, position: i + 1, productId: l.productId, reference: l.product.reference, description: l.product.name,
      unit: l.product.unit, quantity: new Decimal(l.quantity).toFixed(3), unitPriceHt: l.unitPriceHt, discountPercent: l.discountPercent || "0",
      vatCode: l.vatCode, vatRate: l.vatRate, lineHt: totals.lines[i].lineHt, stockShortage: (shortage.get(i) ?? new Decimal(0)).toFixed(3),
    })),
  });
  await tx.posTicketVatTotal.createMany({ data: totals.vat.map((v) => ({ tenantId: ctx.tenantId, ticketId: input.id, ...v })) });

  const cashIn = new Decimal(input.cashAmount || 0).plus(pay.stampAmount);
  if (cashIn.gt(0)) {
    await tx.cashMovement.create({ data: { tenantId: ctx.tenantId, sessionId: session.id, kind: "POS_SALE", amount: cashIn.toFixed(2), label: `Ticket ${number}`, posTicketId: input.id, createdById: ctx.membershipId || null } });
  }
  await postPosTicket(tx, ctx.tenantId, input.id);
  return { id: input.id, number, replayed: false };
}
