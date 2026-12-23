import { randomUUID } from "node:crypto";
import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import type { PaymentMethod, VatBasis, VatRegime } from "@/generated/prisma/client";
import { postEntry } from "./posting";

// Déclaration de TVA (CGI 2026, vérifié le 23/12/2026 : art. 95 fait générateur à l'encaissement, option pour les
// débits ; art. 101 imputation globale, crédit reporté sur la période suivante, déduction dans le mois du paiement ;
// art. 104 prorata ; art. 106-I-6° frais de mission, de réception et de représentation exclus ; art. 106-II taxe non
// déductible au-delà de 5 000 DH réglés autrement que par chèque barré, effet, virement ou compensation ; art. 108
// régime mensuel ou trimestriel ; art. 112-II contenu du relevé des déductions). Montants à valider par
// l'expert-comptable avant le dépôt sur le portail SIMPL de la DGI.

const DAY = 86_400_000;
const d0 = new Decimal(0);
const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export function periodBounds(regime: VatRegime, year: number, period: number) {
  const months = regime === "MONTHLY" ? 1 : 3;
  const max = regime === "MONTHLY" ? 12 : 4;
  if (!Number.isInteger(period) || period < 1 || period > max) throw new ActionError("VALIDATION", "errors.vat_period", { period: ["errors.vat_period"] });
  const start = new Date(Date.UTC(year, (period - 1) * months, 1));
  const end = new Date(Date.UTC(year, period * months, 1) - DAY);
  return { start, end };
}

/** Période (mois ou trimestre) qui contient la date. */
export function periodOf(regime: VatRegime, date: Date) {
  const m = date.getUTCMonth();
  return { year: date.getUTCFullYear(), period: regime === "MONTHLY" ? m + 1 : Math.floor(m / 3) + 1 };
}

export type RateRow = { rate: string; base: string; vat: string };
export type RdRow = {
  /** Clé de la pièce (paiement ou dépense) pour retrouver l'origine. */
  source: string; num: string; des: string; supplier: string; if: string | null; ice: string | null;
  mht: string; tva: string; ttc: string; rate: string; method: PaymentMethod; paymentDate: string; invoiceDate: string;
  kind: "services" | "purchases";
};
export type NonDeductible = { source: string; label: string; vat: string; reason: "cash_limit" | "travel" | "not_recoverable" };
export type VatComputation = {
  regime: VatRegime; basis: VatBasis; year: number; period: number; startDate: string; endDate: string; prorata: string;
  collected: { rows: RateRow[]; total: string; adjustments: string };
  deductible: { services: string; purchases: string; fixedAssets: string; gross: string; afterProrata: string; rows: RdRow[]; reversals: string; nonDeductible: NonDeductible[] };
  previousCredit: string; due: string; carriedCredit: string;
};

type Acc = Map<string, { base: Decimal; vat: Decimal }>;
const addRate = (m: Acc, rate: string, base: Decimal, vat: Decimal) => {
  const k = new Decimal(rate).toFixed(2);
  const v = m.get(k) ?? { base: d0, vat: d0 };
  m.set(k, { base: v.base.plus(base), vat: v.vat.plus(vat) });
};
type VatTotal = { vatRate: Decimal | { toString(): string }; baseHt: { toString(): string }; vatAmount: { toString(): string } };
/** Part payée d'une facture, ventilée par taux au prorata du TTC (encaissement partiel). */
function shares(totals: VatTotal[], totalTtc: { toString(): string }, paid: Decimal) {
  const ttc = new Decimal(totalTtc.toString());
  const ratio = ttc.isZero() ? d0 : paid.div(ttc);
  return totals.map((t) => ({ rate: new Decimal(t.vatRate.toString()).toFixed(2), base: new Decimal(t.baseHt.toString()).mul(ratio), vat: new Decimal(t.vatAmount.toString()).mul(ratio) }));
}
const inPeriod = (d: Date, start: Date, end: Date) => d >= start && d <= end;
/** Annulations : comptées (en moins) dans la période de leur date d'annulation, heure de Casablanca. */
const cancelledIn = (cancelledAt: Date | null, start: Date, end: Date) => !!cancelledAt && inPeriod(casablancaToday(cancelledAt), start, end);
const cancelWindow = (start: Date, end: Date) => ({ gte: new Date(start.getTime() - DAY), lte: new Date(end.getTime() + 2 * DAY) });

async function collectedOf(tx: Tx, basis: VatBasis, start: Date, end: Date) {
  const rates: Acc = new Map();
  let adjustments = d0;
  if (basis === "ENCAISSEMENT") {
    const allocs = await tx.paymentAllocation.findMany({
      where: { OR: [{ payment: { date: { gte: start, lte: end } } }, { payment: { status: "CANCELLED", cancelledAt: cancelWindow(start, end) } }] },
      include: { payment: { select: { date: true, status: true, cancelledAt: true } }, invoice: { select: { totalTtc: true, posTicketId: true, vatTotals: true } } },
    });
    for (const a of allocs) {
      if (a.invoice.posTicketId) continue; // facture d'un ticket : TVA déjà comptée avec le ticket
      const plus = inPeriod(a.payment.date, start, end);
      const minus = a.payment.status === "CANCELLED" && cancelledIn(a.payment.cancelledAt, start, end);
      if (plus === minus) continue;
      for (const s of shares(a.invoice.vatTotals, a.invoice.totalTtc, new Decimal(a.amount.toString()))) {
        addRate(rates, s.rate, plus ? s.base : s.base.neg(), plus ? s.vat : s.vat.neg());
        if (minus) adjustments = adjustments.minus(s.vat);
      }
    }
  } else {
    const docs = await tx.salesDocument.findMany({
      where: { type: { in: ["INVOICE", "CREDIT_NOTE"] }, status: { not: "DRAFT" }, posTicketId: null, date: { gte: start, lte: end } },
      include: { vatTotals: true },
    });
    for (const d of docs) for (const t of d.vatTotals) {
      const sign = d.type === "INVOICE" ? 1 : -1;
      addRate(rates, t.vatRate.toString(), new Decimal(t.baseHt.toString()).mul(sign), new Decimal(t.vatAmount.toString()).mul(sign));
    }
  }
  // Tickets de caisse : vente payée sur le champ, la TVA est due dans la période de la vente.
  const tickets = await tx.posTicket.findMany({
    where: { OR: [{ soldAt: { gte: new Date(start.getTime() - DAY), lte: new Date(end.getTime() + 2 * DAY) } }, { status: "CANCELLED", cancelledAt: cancelWindow(start, end) }] },
    include: { vatTotals: true },
  });
  for (const t of tickets) {
    const plus = inPeriod(casablancaToday(t.soldAt), start, end);
    const minus = t.status === "CANCELLED" && cancelledIn(t.cancelledAt, start, end);
    if (plus === minus) continue;
    for (const v of t.vatTotals) {
      const base = new Decimal(v.baseHt.toString()), vat = new Decimal(v.vatAmount.toString());
      addRate(rates, v.vatRate.toString(), plus ? base : base.neg(), plus ? vat : vat.neg());
      if (minus) adjustments = adjustments.minus(vat);
    }
  }
  const rows = [...rates.entries()].sort(([a], [b]) => Number(b) - Number(a)).map(([rate, v]) => ({ rate, base: r2(v.base).toFixed(2), vat: r2(v.vat).toFixed(2) }));
  const total = rows.reduce((a, r) => a.plus(r.vat), d0);
  return { rows, total: total.toFixed(2), adjustments: r2(adjustments).toFixed(2) };
}

const PURCHASE_ACCOUNT = (code: string) => code.startsWith("611") || (code.startsWith("612") && code !== "6126");

async function deductibleOf(tx: Tx, start: Date, end: Date) {
  const rows: RdRow[] = [];
  const nonDeductible: NonDeductible[] = [];
  let reversals = d0;
  const allocs = await tx.supplierPaymentAllocation.findMany({
    where: { OR: [{ payment: { date: { gte: start, lte: end } } }, { payment: { status: "CANCELLED", cancelledAt: cancelWindow(start, end) } }] },
    include: {
      payment: { select: { id: true, number: true, date: true, status: true, cancelledAt: true, method: true, cashLimitAcknowledged: true } },
      invoice: { include: { vatTotals: true, lines: { include: { product: { select: { kind: true } } } }, supplier: { select: { name: true, ifNumber: true, ice: true } } } },
    },
    orderBy: [{ payment: { date: "asc" } }, { payment: { number: "asc" } }],
  });
  for (const a of allocs) {
    const plus = inPeriod(a.payment.date, start, end);
    const minus = a.payment.status === "CANCELLED" && cancelledIn(a.payment.cancelledAt, start, end);
    if (plus === minus) continue;
    const inv = a.invoice;
    const label = `${inv.supplierReference ?? inv.number ?? ""} — ${inv.supplier.name}`;
    for (const s of shares(inv.vatTotals, inv.totalTtc, new Decimal(a.amount.toString()))) {
      if (s.vat.isZero()) continue;
      if (minus) { reversals = reversals.plus(s.vat); continue; }
      if (a.payment.cashLimitAcknowledged) { nonDeductible.push({ source: `SP:${a.payment.number}`, label, vat: r2(s.vat).toFixed(2), reason: "cash_limit" }); continue; }
      // Ventilation achats / services d'après les lignes de la facture au même taux.
      const sameRate = inv.lines.filter((l) => new Decimal(l.vatRate.toString()).toFixed(2) === s.rate);
      const goods = sameRate.filter((l) => l.product?.kind === "STOCK").reduce((x, l) => x.plus(l.lineHt.toString()), d0);
      const all = sameRate.reduce((x, l) => x.plus(l.lineHt.toString()), d0);
      const parts: [RdRow["kind"], Decimal][] = all.isZero() ? [["services", new Decimal(1)]] : [["purchases", goods.div(all)], ["services", all.minus(goods).div(all)]];
      for (const [kind, part] of parts) {
        if (part.isZero()) continue;
        const mht = r2(s.base.mul(part)), tva = r2(s.vat.mul(part));
        rows.push({
          source: `SP:${a.payment.number}`, num: inv.supplierReference ?? inv.number ?? "", des: (inv.lines[0]?.description ?? inv.supplier.name).slice(0, 200),
          supplier: inv.supplier.name, if: inv.supplier.ifNumber, ice: inv.supplier.ice, mht: mht.toFixed(2), tva: tva.toFixed(2), ttc: mht.plus(tva).toFixed(2),
          rate: s.rate, method: a.payment.method, paymentDate: ymd(a.payment.date), invoiceDate: ymd(inv.date), kind,
        });
      }
    }
  }
  const expenses = await tx.expense.findMany({
    where: { vatAmount: { gt: 0 }, OR: [{ date: { gte: start, lte: end } }, { status: "CANCELLED", cancelledAt: cancelWindow(start, end) }] },
    include: { supplier: { select: { name: true, ifNumber: true, ice: true } } },
    orderBy: [{ date: "asc" }, { number: "asc" }],
  });
  for (const x of expenses) {
    const plus = inPeriod(x.date, start, end);
    const minus = x.status === "CANCELLED" && cancelledIn(x.cancelledAt, start, end);
    if (plus === minus) continue;
    const vat = new Decimal(x.vatAmount.toString());
    const reason: NonDeductible["reason"] | null = !x.vatRecoverable ? "not_recoverable" : x.category === "TRAVEL" ? "travel" : x.cashLimitAcknowledged ? "cash_limit" : null;
    if (minus) { if (!reason) reversals = reversals.plus(vat); continue; }
    if (reason) { nonDeductible.push({ source: `EX:${x.number}`, label: x.label, vat: vat.toFixed(2), reason }); continue; }
    rows.push({
      source: `EX:${x.number}`, num: x.reference ?? x.number, des: x.label.slice(0, 200), supplier: x.supplier?.name ?? x.payee ?? "",
      if: x.supplier?.ifNumber ?? null, ice: x.supplier?.ice ?? null, mht: new Decimal(x.amountHt.toString()).toFixed(2), tva: vat.toFixed(2),
      ttc: new Decimal(x.totalTtc.toString()).toFixed(2), rate: new Decimal(x.vatRate.toString()).toFixed(2), method: x.method,
      paymentDate: ymd(x.date), invoiceDate: ymd(x.date), kind: PURCHASE_ACCOUNT(x.accountCode) ? "purchases" : "services",
    });
  }
  const sum = (k: RdRow["kind"]) => rows.filter((r) => r.kind === k).reduce((a, r) => a.plus(r.tva), d0);
  return { rows, nonDeductible, services: sum("services"), purchases: sum("purchases"), reversals };
}

/** Calcule la déclaration de la période d'après les pièces de l'ERP (sans rien enregistrer). */
export async function computeVat(tx: Tx, o: { regime: VatRegime; basis: VatBasis; prorata: Decimal.Value; year: number; period: number }): Promise<VatComputation> {
  const { start, end } = periodBounds(o.regime, o.year, o.period);
  const collected = await collectedOf(tx, o.basis, start, end);
  const ded = await deductibleOf(tx, start, end);
  const gross = ded.services.plus(ded.purchases).minus(ded.reversals);
  const prorata = new Decimal(o.prorata);
  const afterProrata = r2(gross.mul(prorata).div(100));
  const last = await tx.vatReturn.findFirst({ where: { status: "FILED", endDate: { lt: start } }, orderBy: { endDate: "desc" } });
  const previousCredit = new Decimal(last?.carriedCredit.toString() ?? 0);
  const net = new Decimal(collected.total).minus(afterProrata).minus(previousCredit);
  return {
    regime: o.regime, basis: o.basis, year: o.year, period: o.period, startDate: ymd(start), endDate: ymd(end), prorata: prorata.toFixed(2),
    collected,
    deductible: {
      services: ded.services.toFixed(2), purchases: ded.purchases.toFixed(2), fixedAssets: "0.00", gross: gross.toFixed(2), afterProrata: afterProrata.toFixed(2),
      rows: ded.rows, reversals: ded.reversals.toFixed(2), nonDeductible: ded.nonDeductible,
    },
    previousCredit: previousCredit.toFixed(2), due: (net.gt(0) ? net : d0).toFixed(2), carriedCredit: (net.lt(0) ? net.neg() : d0).toFixed(2),
  };
}

// ── Réglages ──
export type VatSettings = { regime: VatRegime; basis: VatBasis; prorata: string };
export async function vatSettings(tx: Tx): Promise<VatSettings> {
  const s = await tx.tenantSettings.findFirst({ select: { vatRegime: true, vatBasis: true, vatProrata: true } });
  return { regime: s?.vatRegime ?? "QUARTERLY", basis: s?.vatBasis ?? "ENCAISSEMENT", prorata: new Decimal(s?.vatProrata.toString() ?? 100).toFixed(2) };
}
export const getVatSettingsSpec: ActionSpec<Record<string, never>, VatSettings> = {
  permission: "accounting.vat.view", module: "accounting", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => vatSettings(tx),
};
const settingsInput = z.object({
  regime: z.enum(["MONTHLY", "QUARTERLY"]),
  basis: z.enum(["ENCAISSEMENT", "DEBIT"]),
  prorata: z.preprocess((v) => (typeof v === "string" ? v.replace(",", ".").trim() : v), z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, { message: "errors.vat_prorata" }))
    .refine((v) => Number(v) > 0 && Number(v) <= 100, { message: "errors.vat_prorata" }),
});
export const updateVatSettingsSpec: ActionSpec<z.infer<typeof settingsInput>, VatSettings> = {
  permission: "accounting.vat.update", module: "accounting", input: settingsInput,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.tenantSettings.findFirst({ select: { id: true, vatRegime: true, vatBasis: true, vatProrata: true } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    await tx.tenantSettings.update({ where: { id: before.id }, data: { vatRegime: input.regime, vatBasis: input.basis, vatProrata: input.prorata } });
    await recordAudit(tx, ctx, { action: "vat_settings.update", entity: "tenant_settings", entityId: before.id, before, after: input });
    return { regime: input.regime, basis: input.basis, prorata: new Decimal(input.prorata).toFixed(2) };
  },
};

// ── Déclarations ──
const periodInput = z.object({ year: z.coerce.number().int().min(2000).max(2100), period: z.coerce.number().int().min(1).max(12) });
export type VatPreview = VatComputation & {
  filed: { id: string; createdAt: Date; entryNumber: string | null } | null; canFile: boolean; blocker: string | null;
  /** Identifiant fiscal de l'entreprise, obligatoire dans le relevé des déductions. */
  ifNumber: string | null;
};

async function blockerOf(tx: Tx, c: VatComputation): Promise<string | null> {
  if (new Date(`${c.endDate}T00:00:00Z`) >= casablancaToday()) return "errors.vat_period_not_ended";
  if (await tx.vatReturn.findFirst({ where: { status: "FILED", startDate: { gt: new Date(`${c.startDate}T00:00:00Z`) } }, select: { id: true } })) return "errors.vat_later_filed";
  return null;
}

/** Aperçu : la déclaration déposée telle qu'enregistrée, ou le calcul à partir des pièces. */
export const getVatReturnSpec: ActionSpec<z.infer<typeof periodInput>, VatPreview> = {
  permission: "accounting.vat.view", module: "accounting", input: periodInput,
  handler: async ({ input, tx }) => {
    const s = await vatSettings(tx);
    const ifNumber = (await tx.companyProfile.findFirst({ select: { ifNumber: true } }))?.ifNumber ?? null;
    const filed = await tx.vatReturn.findFirst({ where: { year: input.year, period: input.period, regime: s.regime } });
    if (filed) {
      const entry = filed.entryId ? await tx.journalEntry.findUnique({ where: { id: filed.entryId }, select: { number: true } }) : null;
      return { ...(filed.data as unknown as VatComputation), filed: { id: filed.id, createdAt: filed.createdAt, entryNumber: entry?.number ?? null }, canFile: false, blocker: null, ifNumber };
    }
    const c = await computeVat(tx, { ...s, year: input.year, period: input.period });
    const blocker = await blockerOf(tx, c);
    return { ...c, filed: null, canFile: !blocker, blocker, ifNumber };
  },
};

export const VAT_RETURN_SOURCE = "VAT_RETURN";
/**
 * Enregistre la déclaration déposée sur SIMPL : montants figés et écriture OD de liquidation au dernier jour de la
 * période (4455 au débit pour la TVA collectée ; 34552 au crédit pour la TVA déductible ; crédit antérieur 3456 soldé ;
 * TVA due 4456 au crédit, ou nouveau crédit 3456 au débit).
 */
export const fileVatReturnSpec: ActionSpec<z.infer<typeof periodInput>, { id: string; entryNumber: string | null }> = {
  permission: "accounting.vat.validate", module: "accounting", input: periodInput,
  handler: async ({ ctx, input, tx }) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}:vat_return`}))`;
    const s = await vatSettings(tx);
    if (await tx.vatReturn.findFirst({ where: { year: input.year, period: input.period, regime: s.regime }, select: { id: true } })) throw new ActionError("CONFLICT", "errors.vat_already_filed");
    const c = await computeVat(tx, { ...s, year: input.year, period: input.period });
    const blocker = await blockerOf(tx, c);
    if (blocker) throw new ActionError("CONFLICT", blocker);
    const label = `Déclaration TVA ${c.regime === "MONTHLY" ? `mois ${c.period}` : `trimestre ${c.period}`} ${c.year}`;
    const end = new Date(`${c.endDate}T00:00:00Z`);
    let entry: { id: string; number: string } | null = null;
    const id = randomUUID();
    const lines = [
      { account: "4455", label, debit: c.collected.total },
      { account: "34552", label, credit: c.deductible.afterProrata },
      { account: "3456", label, credit: c.previousCredit },
      { account: "4456", label, credit: c.due },
      { account: "3456", label, debit: c.carriedCredit },
    ];
    const nonZero = lines.filter((l) => !new Decimal(l.debit ?? l.credit ?? 0).isZero());
    // Une déclaration négative (régularisations) passerait par une écriture manuelle : on n'écrit que des montants positifs.
    if (nonZero.length >= 2 && [c.collected.total, c.deductible.afterProrata].every((v) => !new Decimal(v).isNeg())) {
      entry = await postEntry(tx, { tenantId: ctx.tenantId, journal: "OD", date: end, label, sourceType: VAT_RETURN_SOURCE, sourceId: id, lines });
    }
    const pos = (v: string) => (new Decimal(v).isNeg() ? "0" : v);
    const r = await tx.vatReturn.create({
      data: {
        id, tenantId: ctx.tenantId, regime: c.regime, basis: c.basis, year: c.year, period: c.period, startDate: new Date(`${c.startDate}T00:00:00Z`), endDate: end,
        prorata: c.prorata, data: c as unknown as object, collected: pos(c.collected.total), deductible: pos(c.deductible.afterProrata), previousCredit: c.previousCredit,
        due: c.due, carriedCredit: c.carriedCredit, status: "FILED", entryId: entry?.id ?? null, createdById: ctx.membershipId || null,
      },
    });
    await recordAudit(tx, ctx, { action: "vat_return.file", entity: "vat_return", entityId: r.id, after: { year: c.year, period: c.period, regime: c.regime, due: c.due, carriedCredit: c.carriedCredit, entry: entry?.number ?? null } });
    return { id: r.id, entryNumber: entry?.number ?? null };
  },
};

export type VatReturnRow = { id: string; year: number; period: number; regime: VatRegime; collected: string; deductible: string; due: string; carriedCredit: string; createdAt: Date };
export const listVatReturnsSpec: ActionSpec<Record<string, never>, VatReturnRow[]> = {
  permission: "accounting.vat.view", module: "accounting", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => (await tx.vatReturn.findMany({ orderBy: [{ year: "desc" }, { period: "desc" }], take: 100 })).map((r) => ({
    id: r.id, year: r.year, period: r.period, regime: r.regime, collected: r.collected.toFixed(2), deductible: r.deductible.toFixed(2), due: r.due.toFixed(2), carriedCredit: r.carriedCredit.toFixed(2), createdAt: r.createdAt,
  })),
};
