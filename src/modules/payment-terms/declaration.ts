import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { casablancaToday } from "@/platform/fiscal/rates";
import { can } from "@/platform/permissions/can";
import { assertModuleEnabled } from "@/platform/tenancy/modules";
import {
  INCOMPLETE_INVOICE_SANCTION, certifierOf, declarationDeadline, fineApplies, fineFor, fineRateDate, lateSanction, monthsLate,
  quarterEnd, quarterOf, quarterStart, type Bracket,
} from "./law";
import { bamRateAt, paymentLawSetting } from "./settings";

// Loi 69-21, art. 78-3 and 78-4 (BO n° 7204 du 15/06/2023). The fine and the quarterly declaration concern the DEBTOR:
// the company that pays its suppliers' invoices late. This statement lists the supplier invoices of the quarter that
// were paid late (with the final fine) or are still unpaid after their due date at the end of the quarter (with a
// provisional fine counted to that date). It prepares the declaration made on the administration's portal: nothing is
// sent from here, and the figures are to be checked by the accountant who certifies the statement.

const MONEY = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const day = (d: Date) => d.toISOString().slice(0, 10);

export type LatePart = {
  kind: "PAID_LATE" | "UNPAID";
  /** Payment date, or the end of the quarter for the unpaid part. */
  date: string; amount: string; method: string | null; reference: string | null; paymentNumber: string | null;
  months: number; ratePercent: string; fine: string;
};
export type DeclarationRow = {
  invoiceId: string; number: string | null; supplierReference: string | null; invoiceDate: string; deliveryDate: string | null; dueDate: string;
  supplier: { name: string; address: string | null; city: string | null; rcNumber: string | null; ifNumber: string | null; ice: string | null };
  nature: string; totalTtc: string; credited: string; unpaid: string; paidLate: string; inDispute: boolean;
  /** false: invoice outside the fine (company bracket, transitional provisions, dispute before the court). */
  fineApplies: boolean; parts: LatePart[]; fine: string; provisionalFine: string;
};
export type PaymentDelaysDeclaration = {
  year: number; quarter: number; from: string; to: string; deadline: string; asOf: string;
  company: { legalName: string; address: string | null; city: string; rcNumber: string | null; rcCity: string | null; ifNumber: string | null; ice: string } | null;
  turnover: { amountHt: string | null; year: number | null; bracket: Bracket | null };
  /** NO_TURNOVER: turnover not entered; EXEMPT: 2 000 000 DH or less (art. 78-1); SUBJECT otherwise. */
  status: "NO_TURNOVER" | "EXEMPT" | "SUBJECT";
  certifier: "AUDITOR" | "ACCOUNTANT" | null; lateSanction: number; incompleteInvoiceSanction: number;
  /** A Bank Al-Maghrib rate used is not yet confirmed by the platform (fiscal referential). */
  usesUnverifiedRate: boolean; missingRate: boolean;
  rows: DeclarationRow[];
  totals: { totalTtc: string; unpaid: string; paidLate: string; fine: string; provisionalFine: string; disputedTtc: string; invoices: number };
};

const currentQuarter = () => quarterOf(casablancaToday());
const input = z.object({
  year: z.preprocess((v) => (v === undefined || v === "" ? currentQuarter().year : Number(v)), z.number().int().min(2023).max(2100)),
  quarter: z.preprocess((v) => (v === undefined || v === "" ? currentQuarter().quarter : Number(v)), z.number().int().min(1).max(4)),
});
type Input = z.output<typeof input>;

export const getPaymentDelaysDeclarationSpec: ActionSpec<Input, PaymentDelaysDeclaration> = {
  permission: "reports.analytics.view", input: input as unknown as z.ZodType<Input>,
  async handler({ ctx, input, tx }) {
    if (!can(ctx.permissions, "purchases.invoices.view") || !can(ctx.permissions, "purchases.payments.view")) throw new ActionError("FORBIDDEN", "errors.forbidden");
    await assertModuleEnabled(tx, "purchases");
    const from = quarterStart(input.year, input.quarter);
    const to = quarterEnd(input.year, input.quarter);
    const today = casablancaToday();
    // A quarter still running is counted to today.
    const asOf = to.getTime() < today.getTime() ? to : today;
    const law = await paymentLawSetting(tx, ctx.tenantId);
    const profile = await tx.companyProfile.findUnique({ where: { tenantId: ctx.tenantId } });

    const invoices = await tx.purchaseDocument.findMany({
      where: { type: "INVOICE", status: "VALIDATED", dueDate: { lt: asOf } },
      orderBy: [{ dueDate: "asc" }, { date: "asc" }],
      select: {
        id: true, number: true, supplierReference: true, date: true, deliveryDate: true, dueDate: true, totalTtc: true, inDispute: true, supplierSnapshot: true,
        supplier: { select: { name: true, address: true, city: true, rcNumber: true, ifNumber: true, ice: true } },
      },
    });
    const ids = invoices.map((i) => i.id);
    const credits = ids.length ? await tx.purchaseDocument.groupBy({ by: ["sourceDocumentId"], where: { type: "CREDIT_NOTE", status: "VALIDATED", sourceDocumentId: { in: ids } }, _sum: { totalTtc: true } }) : [];
    const credited = new Map(credits.map((c) => [c.sourceDocumentId!, new Decimal(c._sum.totalTtc?.toString() ?? "0")]));
    const allocations = ids.length ? await tx.supplierPaymentAllocation.findMany({
      where: { invoiceId: { in: ids }, payment: { status: "VALIDATED" } },
      select: { invoiceId: true, amount: true, payment: { select: { date: true, method: true, reference: true, number: true } } },
      orderBy: { payment: { date: "asc" } },
    }) : [];
    const lines = ids.length ? await tx.purchaseDocumentLine.findMany({ where: { documentId: { in: ids } }, select: { documentId: true, description: true }, orderBy: { position: "asc" } }) : [];

    const rateCache = new Map<string, { ratePercent: string; verified: boolean } | null>();
    let usesUnverifiedRate = false, missingRate = false;
    async function rateFor(due: Date) {
      const k = day(due);
      if (!rateCache.has(k)) rateCache.set(k, await bamRateAt(tx, fineRateDate(due)));
      const r = rateCache.get(k)!;
      if (!r) missingRate = true; else if (!r.verified) usesUnverifiedRate = true;
      return r;
    }

    const rows: DeclarationRow[] = [];
    for (const inv of invoices) {
      const due = inv.dueDate!;
      const net = new Decimal(inv.totalTtc.toString()).minus(credited.get(inv.id) ?? 0);
      const mine = allocations.filter((a) => a.invoiceId === inv.id);
      const paidBy = (d: Date) => mine.filter((a) => a.payment.date.getTime() <= d.getTime()).reduce((s, a) => s.plus(a.amount.toString()), new Decimal(0));
      const lateInQuarter = mine.filter((a) => a.payment.date.getTime() > due.getTime() && a.payment.date.getTime() >= from.getTime() && a.payment.date.getTime() <= asOf.getTime());
      const unpaid = Decimal.max(net.minus(paidBy(asOf)), 0);
      if (lateInQuarter.length === 0 && unpaid.lte(0)) continue;

      const applies = !inv.inDispute && fineApplies({ bracket: law.bracket, invoiceDate: inv.date, totalTtc: inv.totalTtc.toString() });
      const rate = applies ? await rateFor(due) : null;
      const part = (kind: LatePart["kind"], date: Date, amount: Decimal, p?: { method: string; reference: string | null; number: string }): LatePart => {
        const months = monthsLate(due, date);
        const f = applies && rate ? fineFor({ amount: amount.toFixed(2), months, bamRatePercent: rate.ratePercent }) : { ratePercent: "0.00", amount: "0.00" };
        return { kind, date: day(date), amount: MONEY(amount), method: p?.method ?? null, reference: p?.reference ?? null, paymentNumber: p?.number ?? null, months, ratePercent: f.ratePercent, fine: f.amount };
      };
      const parts = lateInQuarter.map((a) => part("PAID_LATE", a.payment.date, new Decimal(a.amount.toString()), a.payment));
      if (unpaid.gt(0)) parts.push(part("UNPAID", asOf, unpaid));
      const s = inv.supplier;
      const sum = (k: LatePart["kind"], f: (p: LatePart) => string) => parts.filter((p) => p.kind === k).reduce((acc, p) => acc.plus(f(p)), new Decimal(0));
      rows.push({
        invoiceId: inv.id, number: inv.number, supplierReference: inv.supplierReference, invoiceDate: day(inv.date), deliveryDate: inv.deliveryDate ? day(inv.deliveryDate) : null, dueDate: day(due),
        supplier: { name: s.name, address: s.address, city: s.city, rcNumber: s.rcNumber, ifNumber: s.ifNumber, ice: s.ice },
        nature: [...new Set(lines.filter((l) => l.documentId === inv.id).map((l) => l.description))].join(" ; ").slice(0, 300),
        totalTtc: MONEY(new Decimal(inv.totalTtc.toString())), credited: MONEY(credited.get(inv.id) ?? new Decimal(0)),
        unpaid: MONEY(unpaid), paidLate: MONEY(sum("PAID_LATE", (p) => p.amount)), inDispute: inv.inDispute, fineApplies: applies, parts,
        fine: MONEY(sum("PAID_LATE", (p) => p.fine)), provisionalFine: MONEY(sum("UNPAID", (p) => p.fine)),
      });
    }
    const total = (f: (r: DeclarationRow) => string, only?: (r: DeclarationRow) => boolean) =>
      MONEY(rows.filter(only ?? (() => true)).reduce((a, r) => a.plus(f(r)), new Decimal(0)));
    return {
      year: input.year, quarter: input.quarter, from: day(from), to: day(to), deadline: day(declarationDeadline(input.year, input.quarter)), asOf: day(asOf),
      company: profile ? { legalName: profile.legalName, address: profile.address, city: profile.city, rcNumber: profile.rcNumber, rcCity: profile.rcCity, ifNumber: profile.ifNumber, ice: profile.ice } : null,
      turnover: { amountHt: law.annualTurnoverHt, year: law.turnoverYear, bracket: law.bracket },
      status: law.bracket === null ? "NO_TURNOVER" : law.bracket === "EXEMPT" ? "EXEMPT" : "SUBJECT",
      certifier: law.annualTurnoverHt ? certifierOf(law.annualTurnoverHt) : null,
      lateSanction: law.bracket ? lateSanction(law.bracket) : 0, incompleteInvoiceSanction: INCOMPLETE_INVOICE_SANCTION,
      usesUnverifiedRate, missingRate, rows,
      totals: {
        totalTtc: total((r) => r.totalTtc), unpaid: total((r) => r.unpaid), paidLate: total((r) => r.paidLate), fine: total((r) => r.fine),
        provisionalFine: total((r) => r.provisionalFine), disputedTtc: total((r) => r.totalTtc, (r) => r.inDispute), invoices: rows.length,
      },
    };
  },
};
