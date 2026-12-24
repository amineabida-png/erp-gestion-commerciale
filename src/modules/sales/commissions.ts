import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { optionalText } from "@/modules/settings/shared";

// Sales reps (wave C). The rep of an invoice is the customer's, frozen when the invoice is validated (older invoices:
// the customer's current rep). Commission is earned on what is collected: each payment applied to an invoice of the rep,
// brought back to HT (invoice HT / TTC) and split over the invoice lines by their HT, at the rate of the line's product
// family: rep + family, then rep alone, then family alone, else 0. A cancelled payment is taken off in the month it was
// cancelled (Casablanca date). Credit notes reduce the invoiced revenue (target), not the commission (no money comes in).

const d0 = new Decimal(0);
const DAY = 86_400_000;
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: "errors.month_format" });
const optUuid = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.uuid().optional());
const money = z.string().transform((v) => v.replace(",", ".").replace(/\s/g, "")).pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, { message: "errors.amount_format" }));
const rate = z.string().transform((v) => v.replace(",", ".").trim()).pipe(z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, { message: "errors.rate_format" }))
  .refine((v) => Number(v) <= 100, { message: "errors.rate_format" });

export function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 0));
  return { year: y, month: m, start, end };
}
const inPeriod = (d: Date, start: Date, end: Date) => d >= start && d <= end;

type Rule = { membershipId: string | null; categoryId: string | null; ratePercent: Decimal };
export function rateFor(rules: Rule[], membershipId: string, categoryId: string | null): Decimal {
  const pick = (m: string | null, c: string | null) => rules.find((r) => r.membershipId === m && r.categoryId === c)?.ratePercent;
  return (categoryId ? pick(membershipId, categoryId) : undefined) ?? pick(membershipId, null) ?? (categoryId ? pick(null, categoryId) : undefined) ?? d0;
}

async function loadRules(tx: Tx): Promise<Rule[]> {
  const rows = await tx.commissionRule.findMany();
  return rows.map((r) => ({ membershipId: r.membershipId, categoryId: r.categoryId, ratePercent: new Decimal(r.ratePercent.toString()) }));
}

export type CommissionDetail = {
  paymentNumber: string; paymentDate: Date; cancelled: boolean; invoiceId: string; invoiceNumber: string; customer: string;
  collectedTtc: string; collectedHt: string; commission: string;
};
type RepTotals = { invoicedHt: Decimal; collectedHt: Decimal; commission: Decimal; details: CommissionDetail[] };

/** Revenue invoiced, collected (HT) and commission of each rep for one month. */
export async function computeCommissions(tx: Tx, month: string, onlyRep?: string): Promise<Map<string, RepTotals>> {
  const { start, end } = monthBounds(month);
  const rules = await loadRules(tx);
  const out = new Map<string, RepTotals>();
  const acc = (rep: string) => { let r = out.get(rep); if (!r) { r = { invoicedHt: d0, collectedHt: d0, commission: d0, details: [] }; out.set(rep, r); } return r; };

  const docs = await tx.salesDocument.findMany({
    where: { type: { in: ["INVOICE", "CREDIT_NOTE"] }, status: "VALIDATED", posTicketId: null, date: { gte: start, lte: end } },
    select: { type: true, totalHt: true, salesRepId: true, customer: { select: { salesRepId: true } } },
  });
  for (const d of docs) {
    const rep = d.salesRepId ?? d.customer.salesRepId;
    if (!rep || (onlyRep && rep !== onlyRep)) continue;
    const r = acc(rep);
    r.invoicedHt = r.invoicedHt.plus(new Decimal(d.totalHt.toString()).mul(d.type === "INVOICE" ? 1 : -1));
  }

  const allocs = await tx.paymentAllocation.findMany({
    where: { OR: [{ payment: { date: { gte: start, lte: end } } }, { payment: { status: "CANCELLED", cancelledAt: { gte: new Date(start.getTime() - DAY), lte: new Date(end.getTime() + 2 * DAY) } } }] },
    include: {
      payment: { select: { number: true, date: true, status: true, cancelledAt: true } },
      invoice: {
        select: {
          id: true, number: true, totalHt: true, totalTtc: true, salesRepId: true, posTicketId: true,
          customer: { select: { name: true, salesRepId: true } },
          lines: { select: { lineHt: true, product: { select: { categoryId: true } } } },
        },
      },
    },
    orderBy: [{ payment: { date: "asc" } }, { payment: { number: "asc" } }],
  });
  for (const a of allocs) {
    const inv = a.invoice;
    if (inv.posTicketId) continue;
    const rep = inv.salesRepId ?? inv.customer.salesRepId;
    if (!rep || (onlyRep && rep !== onlyRep)) continue;
    const plus = inPeriod(a.payment.date, start, end);
    const minus = a.payment.status === "CANCELLED" && !!a.payment.cancelledAt && inPeriod(casablancaToday(a.payment.cancelledAt), start, end);
    if (!plus && !minus) continue;
    const ttc = new Decimal(inv.totalTtc.toString());
    const ht = new Decimal(inv.totalHt.toString());
    const paidTtc = new Decimal(a.amount.toString());
    const paidHt = ttc.isZero() ? d0 : paidTtc.mul(ht).div(ttc);
    let commission = d0;
    if (!ht.isZero()) {
      for (const l of inv.lines) {
        const share = new Decimal(l.lineHt.toString()).div(ht);
        commission = commission.plus(paidHt.mul(share).mul(rateFor(rules, rep, l.product?.categoryId ?? null)).div(100));
      }
    }
    // Paid and cancelled in the same month: both lines are shown, they cancel each other out.
    const r = acc(rep);
    for (const sign of [...(plus ? [1] : []), ...(minus ? [-1] : [])]) {
      r.collectedHt = r.collectedHt.plus(paidHt.mul(sign));
      r.commission = r.commission.plus(commission.mul(sign));
      r.details.push({
        paymentNumber: a.payment.number, paymentDate: a.payment.date, cancelled: sign < 0, invoiceId: inv.id, invoiceNumber: inv.number ?? "", customer: inv.customer.name,
        collectedTtc: paidTtc.mul(sign).toFixed(2), collectedHt: paidHt.mul(sign).toFixed(2), commission: commission.mul(sign).toFixed(2),
      });
    }
  }
  return out;
}

async function repNames(tx: Tx, tenantId: string, ids?: string[]) {
  const rows = await tx.membership.findMany({ where: { tenantId, ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, status: true, user: { select: { name: true, email: true } } } });
  return new Map(rows.map((m) => [m.id, { name: m.user.name || m.user.email, active: m.status === "ACTIVE" }]));
}

const canManage = (permissions: ReadonlySet<string>) => permissions.has("sales.commissions.update");

export type RepRow = {
  membershipId: string; name: string; targetHt: string | null; invoicedHt: string; collectedHt: string; achievement: string | null; commission: string;
  payout: { amount: string; paidAt: Date; reference: string | null } | null;
};
const overviewInput = z.object({ month: monthSchema });
/**
 * One month for each rep: target, invoiced HT, collected HT, achievement (invoiced / target) and commission (frozen
 * amount once paid). A member without `sales.commissions.update` only sees their own figures.
 */
export const commissionsOverviewSpec: ActionSpec<z.output<typeof overviewInput>, { month: string; ended: boolean; rows: RepRow[]; manage: boolean }> = {
  permission: "sales.commissions.view", module: "sales", input: overviewInput,
  handler: async ({ ctx, input, tx }) => {
    const manage = canManage(ctx.permissions);
    const only = manage ? undefined : ctx.membershipId;
    const { year, month, end } = monthBounds(input.month);
    const totals = await computeCommissions(tx, input.month, only);
    const targets = await tx.salesTarget.findMany({ where: { year, month, ...(only ? { membershipId: only } : {}) } });
    const payouts = await tx.commissionPayout.findMany({ where: { year, month, ...(only ? { membershipId: only } : {}) } });
    const reps = only ? [only] : [...new Set([
      ...totals.keys(), ...targets.map((t) => t.membershipId), ...payouts.map((p) => p.membershipId),
      ...(await tx.customer.findMany({ where: { salesRepId: { not: null } }, select: { salesRepId: true }, distinct: ["salesRepId"] })).map((c) => c.salesRepId!),
    ])];
    const names = await repNames(tx, ctx.tenantId, reps);
    const rows = reps.map((id) => {
      const t = totals.get(id);
      const target = targets.find((x) => x.membershipId === id);
      const payout = payouts.find((x) => x.membershipId === id);
      const invoiced = t?.invoicedHt ?? d0;
      return {
        membershipId: id, name: names.get(id)?.name ?? "—", targetHt: target ? target.amountHt.toFixed(2) : null,
        invoicedHt: invoiced.toFixed(2), collectedHt: (t?.collectedHt ?? d0).toFixed(2),
        achievement: target && !new Decimal(target.amountHt.toString()).isZero() ? invoiced.div(target.amountHt.toString()).mul(100).toFixed(1) : null,
        commission: payout ? payout.amount.toFixed(2) : (t?.commission ?? d0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
        payout: payout ? { amount: payout.amount.toFixed(2), paidAt: payout.paidAt, reference: payout.reference } : null,
      };
    }).sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return { month: input.month, ended: end < casablancaToday(), rows, manage };
  },
};

const statementInput = z.object({ month: monthSchema, membershipId: z.uuid() });
/** Commission statement of one rep for one month: each payment counted, with its HT and commission. */
export const commissionStatementSpec: ActionSpec<z.output<typeof statementInput>, { name: string; month: string; collectedHt: string; commission: string; payout: RepRow["payout"]; details: CommissionDetail[] }> = {
  permission: "sales.commissions.view", module: "sales", input: statementInput,
  handler: async ({ ctx, input, tx }) => {
    if (!canManage(ctx.permissions) && input.membershipId !== ctx.membershipId) throw new ActionError("FORBIDDEN", "errors.forbidden");
    const names = await repNames(tx, ctx.tenantId, [input.membershipId]);
    if (!names.has(input.membershipId)) throw new ActionError("NOT_FOUND", "errors.notFound");
    const { year, month } = monthBounds(input.month);
    const t = (await computeCommissions(tx, input.month, input.membershipId)).get(input.membershipId);
    const payout = await tx.commissionPayout.findUnique({ where: { tenantId_membershipId_year_month: { tenantId: ctx.tenantId, membershipId: input.membershipId, year, month } } });
    return {
      name: names.get(input.membershipId)!.name, month: input.month, collectedHt: (t?.collectedHt ?? d0).toFixed(2),
      commission: (t?.commission ?? d0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      payout: payout ? { amount: payout.amount.toFixed(2), paidAt: payout.paidAt, reference: payout.reference } : null,
      details: t?.details ?? [],
    };
  },
};

// ── Taux et objectifs ──
export type RuleRow = { id: string; membershipId: string | null; rep: string | null; categoryId: string | null; category: string | null; ratePercent: string };
export const listCommissionRulesSpec: ActionSpec<Record<string, never>, { rules: RuleRow[]; reps: { id: string; name: string }[]; categories: { id: string; name: string }[] }> = {
  permission: "sales.commissions.view", module: "sales", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) => {
    const manage = canManage(ctx.permissions);
    const rules = await tx.commissionRule.findMany({ where: manage ? {} : { OR: [{ membershipId: ctx.membershipId }, { membershipId: null }] } });
    const names = await repNames(tx, ctx.tenantId);
    const categories = await tx.productCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true } });
    const cat = new Map(categories.map((c) => [c.id, c.name]));
    return {
      rules: rules.map((r) => ({ id: r.id, membershipId: r.membershipId, rep: r.membershipId ? names.get(r.membershipId)?.name ?? "—" : null, categoryId: r.categoryId, category: r.categoryId ? cat.get(r.categoryId) ?? "—" : null, ratePercent: r.ratePercent.toFixed(2) }))
        // Per rep (rates for every rep last), the general rate before the family rates.
        .sort((a, b) => Number(a.rep === null) - Number(b.rep === null) || (a.rep ?? "").localeCompare(b.rep ?? "", "fr")
          || Number(a.category !== null) - Number(b.category !== null) || (a.category ?? "").localeCompare(b.category ?? "", "fr")),
      reps: manage ? [...names.entries()].filter(([, v]) => v.active).map(([id, v]) => ({ id, name: v.name })).sort((a, b) => a.name.localeCompare(b.name, "fr")) : [],
      categories: manage ? categories.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name })) : [],
    };
  },
};

async function assertRep(tx: Tx, tenantId: string, id: string, field = "membershipId") {
  const m = await tx.membership.findFirst({ where: { id, tenantId, status: "ACTIVE" }, select: { id: true } });
  if (!m) throw new ActionError("NOT_FOUND", "errors.notFound", { [field]: ["errors.notFound"] });
}

const ruleInput = z.object({ membershipId: optUuid, categoryId: optUuid, ratePercent: rate }).superRefine((v, c) => {
  if (!v.membershipId && !v.categoryId) c.addIssue({ code: "custom", path: ["membershipId"], message: "errors.commission_scope_required" });
});
/** Sets the rate of a scope (rep and/or family): replaces the existing rate of the same scope. */
export const saveCommissionRuleSpec: ActionSpec<z.output<typeof ruleInput>, { id: string }> = {
  permission: "sales.commissions.update", module: "sales", input: ruleInput as unknown as z.ZodType<z.output<typeof ruleInput>>,
  handler: async ({ ctx, input, tx }) => {
    if (input.membershipId) await assertRep(tx, ctx.tenantId, input.membershipId);
    if (input.categoryId && !(await tx.productCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) throw new ActionError("NOT_FOUND", "errors.notFound", { categoryId: ["errors.notFound"] });
    const scope = { membershipId: input.membershipId ?? null, categoryId: input.categoryId ?? null };
    const existing = await tx.commissionRule.findFirst({ where: scope });
    const r = existing
      ? await tx.commissionRule.update({ where: { id: existing.id }, data: { ratePercent: input.ratePercent } })
      : await tx.commissionRule.create({ data: { tenantId: ctx.tenantId, ...scope, ratePercent: input.ratePercent } });
    await recordAudit(tx, ctx, { action: "sales.commission_rule_saved", entity: "commission_rule", entityId: r.id, before: existing, after: r });
    return { id: r.id };
  },
};

export const deleteCommissionRuleSpec: ActionSpec<{ id: string }, { id: string }> = {
  permission: "sales.commissions.update", module: "sales", input: z.object({ id: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const r = await tx.commissionRule.findUnique({ where: { id: input.id } });
    if (!r) throw new ActionError("NOT_FOUND", "errors.notFound");
    await tx.commissionRule.delete({ where: { id: r.id } });
    await recordAudit(tx, ctx, { action: "sales.commission_rule_deleted", entity: "commission_rule", entityId: r.id, before: r });
    return { id: r.id };
  },
};

const targetInput = z.object({ membershipId: z.uuid({ message: "errors.required" }), month: monthSchema, amountHt: money });
export const setSalesTargetSpec: ActionSpec<z.output<typeof targetInput>, { id: string }> = {
  permission: "sales.commissions.update", module: "sales", input: targetInput,
  handler: async ({ ctx, input, tx }) => {
    await assertRep(tx, ctx.tenantId, input.membershipId);
    const { year, month } = monthBounds(input.month);
    const key = { tenantId_membershipId_year_month: { tenantId: ctx.tenantId, membershipId: input.membershipId, year, month } };
    const before = await tx.salesTarget.findUnique({ where: key });
    const t = await tx.salesTarget.upsert({ where: key, update: { amountHt: input.amountHt }, create: { tenantId: ctx.tenantId, membershipId: input.membershipId, year, month, amountHt: input.amountHt } });
    await recordAudit(tx, ctx, { action: "sales.target_set", entity: "sales_target", entityId: t.id, before, after: t });
    return { id: t.id };
  },
};

const payInput = z.object({ membershipId: z.uuid(), month: monthSchema, reference: optionalText(100) });
/** Marks a finished month as paid: the commission computed now is frozen (never changed afterwards). */
export const markCommissionPaidSpec: ActionSpec<z.output<typeof payInput>, { id: string; amount: string }> = {
  permission: "sales.commissions.validate", module: "sales", input: payInput,
  handler: async ({ ctx, input, tx }) => {
    const { year, month, end } = monthBounds(input.month);
    if (end >= casablancaToday()) throw new ActionError("CONFLICT", "errors.commission_period_not_ended");
    const names = await repNames(tx, ctx.tenantId, [input.membershipId]);
    if (!names.has(input.membershipId)) throw new ActionError("NOT_FOUND", "errors.notFound");
    const existing = await tx.commissionPayout.findUnique({ where: { tenantId_membershipId_year_month: { tenantId: ctx.tenantId, membershipId: input.membershipId, year, month } } });
    if (existing) throw new ActionError("CONFLICT", "errors.commission_already_paid");
    const t = (await computeCommissions(tx, input.month, input.membershipId)).get(input.membershipId);
    const amount = (t?.commission ?? d0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (amount.lte(0)) throw new ActionError("CONFLICT", "errors.commission_nothing_due");
    const p = await tx.commissionPayout.create({
      data: { tenantId: ctx.tenantId, membershipId: input.membershipId, year, month, baseHt: (t?.collectedHt ?? d0).toFixed(2), amount: amount.toFixed(2), reference: input.reference ?? null, paidAt: casablancaToday(), createdById: ctx.membershipId || null },
    });
    await recordAudit(tx, ctx, { action: "sales.commission_paid", entity: "commission_payout", entityId: p.id, after: p });
    return { id: p.id, amount: amount.toFixed(2) };
  },
};
