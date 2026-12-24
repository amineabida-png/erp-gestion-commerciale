import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { can } from "@/platform/permissions/can";
import { agingRows } from "@/modules/reports/specs";

// Payment reminders (wave D). An invoice is overdue when something remains due after its due date (credit notes and
// payments deducted, same computation as the ageing report). A reminder is a letter at level 1 (friendly reminder),
// 2 (second reminder) or 3 (formal notice), in French, Arabic or English; each one sent is kept (never changed).

export type OverdueInvoice = { id: string; number: string | null; date: string; dueDate: string; remaining: string; daysLate: number };
export type DunningRow = {
  customerId: string; code: string | null; name: string; invoices: number; overdue: string; maxDaysLate: number;
  last: { id: string; level: number; date: string } | null; nextLevel: number;
};

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function overdueByCustomer(tx: Tx, customerId?: string) {
  const today = casablancaToday();
  const open = (await agingRows(tx, "receivables", today)).filter((o) => o.late > 0 && (!customerId || o.party_id === customerId));
  const docs = await tx.salesDocument.findMany({ where: { id: { in: open.map((o) => o.id) } }, select: { id: true, number: true, date: true } });
  const doc = new Map(docs.map((d) => [d.id, d]));
  return open.map((o) => ({
    customerId: o.party_id, code: o.code, name: o.name,
    invoice: { id: o.id, number: doc.get(o.id)?.number ?? null, date: ymd(doc.get(o.id)?.date ?? o.due), dueDate: ymd(o.due), remaining: o.remaining.toFixed(2), daysLate: o.late } satisfies OverdueInvoice,
  }));
}

function assertReceivables(perms: ReadonlySet<string>) {
  if (!can(perms, "sales.invoices.view") || !can(perms, "sales.payments.view")) throw new ActionError("FORBIDDEN", "errors.forbidden");
}

export const listDunningSpec: ActionSpec<Record<string, never>, DunningRow[]> = {
  permission: "sales.dunning.view", module: "sales", input: empty,
  async handler({ ctx, tx }) {
    assertReceivables(ctx.permissions);
    const rows = await overdueByCustomer(tx);
    const letters = await tx.dunningLetter.findMany({ where: { customerId: { in: [...new Set(rows.map((r) => r.customerId))] } }, orderBy: { createdAt: "desc" }, select: { id: true, customerId: true, level: true, date: true } });
    const by = new Map<string, DunningRow>();
    for (const r of rows) {
      const cur = by.get(r.customerId);
      if (cur) {
        cur.invoices++;
        cur.overdue = new Decimal(cur.overdue).plus(r.invoice.remaining).toFixed(2);
        cur.maxDaysLate = Math.max(cur.maxDaysLate, r.invoice.daysLate);
      } else {
        const l = letters.find((x) => x.customerId === r.customerId);
        by.set(r.customerId, {
          customerId: r.customerId, code: r.code, name: r.name, invoices: 1, overdue: r.invoice.remaining, maxDaysLate: r.invoice.daysLate,
          last: l ? { id: l.id, level: l.level, date: ymd(l.date) } : null, nextLevel: l ? Math.min(3, l.level + 1) : 1,
        });
      }
    }
    return [...by.values()].sort((a, b) => b.maxDaysLate - a.maxDaysLate || Number(b.overdue) - Number(a.overdue));
  },
};

const sendInput = z.object({ customerId: z.uuid(), level: z.coerce.number().int().min(1).max(3), language: z.enum(["fr", "ar", "en"]) });
/** Records a reminder for every invoice of the customer overdue today; the letter is then printed from its page. */
export const recordDunningSpec: ActionSpec<z.output<typeof sendInput>, { id: string }> = {
  permission: "sales.dunning.create", module: "sales", input: sendInput as unknown as z.ZodType<z.output<typeof sendInput>>,
  async handler({ ctx, input, tx }) {
    assertReceivables(ctx.permissions);
    const rows = await overdueByCustomer(tx, input.customerId);
    if (rows.length === 0) throw new ActionError("CONFLICT", "errors.dunning_nothing_overdue");
    const amount = rows.reduce((a, r) => a.plus(r.invoice.remaining), new Decimal(0));
    const l = await tx.dunningLetter.create({
      data: { tenantId: ctx.tenantId, customerId: input.customerId, level: input.level, date: casablancaToday(), language: input.language, invoiceIds: rows.map((r) => r.invoice.id), amountDue: amount.toFixed(2), createdBy: ctx.membershipId },
      select: { id: true },
    });
    await recordAudit(tx, ctx, { action: "dunning.record", entity: "dunning_letter", entityId: l.id, after: { customerId: input.customerId, level: input.level, amount: amount.toFixed(2), invoices: rows.length } });
    return l;
  },
};

export type DunningLetterView = {
  id: string; level: number; date: string; language: "fr" | "ar" | "en"; amountDue: string;
  customer: { id: string; code: string | null; name: string; address: string | null; city: string | null; ice: string | null };
  seller: { legalName: string; tradeName: string | null; address: string | null; city: string | null; phone: string | null; email: string | null; ice: string; rib: string | null; bankName: string | null } | null;
  invoices: { id: string; number: string | null; date: string; dueDate: string | null; totalTtc: string }[];
  history: { id: string; level: number; date: string }[];
};

export const getDunningLetterSpec: ActionSpec<{ id: string }, DunningLetterView> = {
  permission: "sales.dunning.view", module: "sales", input: z.object({ id: z.uuid() }),
  async handler({ ctx, input, tx }) {
    assertReceivables(ctx.permissions);
    const l = await tx.dunningLetter.findUnique({ where: { id: input.id } });
    if (!l) throw new ActionError("NOT_FOUND", "errors.notFound");
    const [c, seller, invoices, history] = await Promise.all([
      tx.customer.findUniqueOrThrow({ where: { id: l.customerId }, select: { id: true, code: true, name: true, billingAddress: true, billingCity: true, ice: true } }),
      tx.companyProfile.findFirst({ select: { legalName: true, tradeName: true, address: true, city: true, phone: true, email: true, ice: true, rib: true, bankName: true } }),
      tx.salesDocument.findMany({ where: { id: { in: l.invoiceIds } }, orderBy: { date: "asc" }, select: { id: true, number: true, date: true, dueDate: true, totalTtc: true } }),
      tx.dunningLetter.findMany({ where: { customerId: l.customerId }, orderBy: { createdAt: "asc" }, select: { id: true, level: true, date: true } }),
    ]);
    return {
      id: l.id, level: l.level, date: ymd(l.date), language: l.language as DunningLetterView["language"], amountDue: l.amountDue.toFixed(2),
      customer: { id: c.id, code: c.code, name: c.name, address: c.billingAddress, city: c.billingCity, ice: c.ice },
      seller,
      invoices: invoices.map((d) => ({ id: d.id, number: d.number, date: ymd(d.date), dueDate: d.dueDate ? ymd(d.dueDate) : null, totalTtc: d.totalTtc.toFixed(2) })),
      history: history.map((h) => ({ id: h.id, level: h.level, date: ymd(h.date) })),
    };
  },
};

export const listCustomerOverdueSpec: ActionSpec<{ customerId: string }, OverdueInvoice[]> = {
  permission: "sales.dunning.view", module: "sales", input: z.object({ customerId: z.uuid() }),
  async handler({ ctx, input, tx }) {
    assertReceivables(ctx.permissions);
    return (await overdueByCustomer(tx, input.customerId)).map((r) => r.invoice);
  },
};
