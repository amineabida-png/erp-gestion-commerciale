import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import type { RequestContext } from "@/platform/auth/context";

// Lettrage des comptes de tiers : on rapproche les lignes d'un même client (3421) ou fournisseur (4411) dont le total
// des débits égale celui des crédits (facture et règlement). Les écritures ne changent pas : le lettrage est à part et
// peut être défait.

export const LETTERING_ACCOUNTS = ["3421", "4411"] as const;
const opt = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());

/** A, B, …, Z, AA, AB… (numérotation des lettrages de l'entreprise). */
export function letteringCode(n: number): string {
  let s = "";
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
}
export function letteringNumber(code: string): number {
  return [...code].reduce((a, c) => a * 26 + (c.charCodeAt(0) - 64), 0);
}

async function nextCode(tx: Tx, tenantId: string): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${tenantId}:lettering`}))`;
  const codes = await tx.journalLettering.findMany({ select: { code: true } });
  return letteringCode(codes.reduce((m, c) => Math.max(m, letteringNumber(c.code)), 0) + 1);
}

export type LetterableLine = {
  id: string; date: Date; journal: string; number: string; label: string; debit: string; credit: string;
  thirdId: string | null; third: string | null; lettering: string | null; letteringId: string | null;
};
const listInput = z.object({
  account: z.enum(LETTERING_ACCOUNTS),
  thirdId: opt(z.uuid()),
  status: z.enum(["open", "all"]).default("open"),
});
/** Lignes d'un compte de tiers (non lettrées par défaut), triées par tiers puis par date. */
export const listLetterableLinesSpec: ActionSpec<z.infer<typeof listInput>, { lines: LetterableLine[]; thirds: { id: string; name: string; balance: string; open: number }[] }> = {
  permission: "accounting.lettering.view", module: "accounting", input: listInput,
  handler: async ({ input, tx }) => {
    const customer = input.account === "3421";
    const thirdKey = customer ? "customerId" : "supplierId";
    const lines = await tx.journalLine.findMany({
      where: { accountCode: input.account, ...(input.thirdId ? { [thirdKey]: input.thirdId } : {}), ...(input.status === "open" ? { lettering: null } : {}) },
      include: { entry: true, lettering: { include: { lettering: { select: { code: true, id: true } } } } },
      orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }],
      take: 3000,
    });
    const ids = [...new Set(lines.map((l) => (customer ? l.customerId : l.supplierId)).filter(Boolean))] as string[];
    const names = new Map(
      customer
        ? (await tx.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((c) => [c.id, c.name])
        : (await tx.supplier.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]),
    );
    const open = new Map<string, { balance: Decimal; open: number }>();
    for (const l of lines) {
      const t = (customer ? l.customerId : l.supplierId) ?? "";
      if (l.lettering) continue;
      const o = open.get(t) ?? { balance: new Decimal(0), open: 0 };
      open.set(t, { balance: o.balance.plus(l.debit.toString()).minus(l.credit.toString()), open: o.open + 1 });
    }
    return {
      lines: lines.map((l) => {
        const t = customer ? l.customerId : l.supplierId;
        return {
          id: l.id, date: l.entry.date, journal: l.entry.journal, number: l.entry.number, label: l.label, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2),
          thirdId: t, third: t ? names.get(t) ?? null : null, lettering: l.lettering?.lettering.code ?? null, letteringId: l.lettering?.lettering.id ?? null,
        };
      }),
      thirds: [...open.entries()].filter(([id]) => id).map(([id, o]) => ({ id, name: names.get(id) ?? id, balance: o.balance.toFixed(2), open: o.open })).sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
};

const letterInput = z.object({ lineIds: z.array(z.uuid()).min(2).max(500) });
/** Lettre des lignes d'un même compte et d'un même tiers dont les débits égalent les crédits. */
export const letterLinesSpec: ActionSpec<z.infer<typeof letterInput>, { id: string; code: string }> = {
  permission: "accounting.lettering.update", module: "accounting", input: letterInput,
  handler: async ({ ctx, input, tx }) => {
    const ids = [...new Set(input.lineIds)];
    const lines = await tx.journalLine.findMany({ where: { id: { in: ids } }, include: { lettering: true } });
    if (lines.length !== ids.length) throw new ActionError("NOT_FOUND", "errors.notFound");
    const account = lines[0].accountCode;
    if (!(LETTERING_ACCOUNTS as readonly string[]).includes(account) || lines.some((l) => l.accountCode !== account)) throw new ActionError("CONFLICT", "errors.lettering_same_account");
    const third = (l: (typeof lines)[number]) => (account === "3421" ? l.customerId : l.supplierId);
    if (!third(lines[0]) || lines.some((l) => third(l) !== third(lines[0]))) throw new ActionError("CONFLICT", "errors.lettering_same_third");
    if (lines.some((l) => l.lettering)) throw new ActionError("CONFLICT", "errors.lettering_already");
    const sum = lines.reduce((a, l) => a.plus(l.debit.toString()).minus(l.credit.toString()), new Decimal(0));
    if (!sum.isZero()) throw new ActionError("CONFLICT", "errors.lettering_unbalanced");
    return letter(tx, ctx, account, third(lines[0])!, ids);
  },
};

async function letter(tx: Tx, ctx: RequestContext, account: string, thirdId: string, lineIds: string[]) {
  const code = await nextCode(tx, ctx.tenantId);
  const l = await tx.journalLettering.create({
    data: { tenantId: ctx.tenantId, code, accountCode: account, ...(account === "3421" ? { customerId: thirdId } : { supplierId: thirdId }), createdById: ctx.membershipId || null },
  });
  await tx.journalLineLettering.createMany({ data: lineIds.map((lineId) => ({ tenantId: ctx.tenantId, lineId, letteringId: l.id })) });
  await recordAudit(tx, ctx, { action: "lettering.create", entity: "journal_lettering", entityId: l.id, after: { code, account, lines: lineIds.length } });
  return { id: l.id, code };
}

const autoInput = z.object({ account: z.enum(LETTERING_ACCOUNTS) });
/** Lettre d'un coup, pour chaque tiers dont les lignes non lettrées se soldent à zéro, toutes ces lignes. */
export const autoLetterSpec: ActionSpec<z.infer<typeof autoInput>, { count: number }> = {
  permission: "accounting.lettering.update", module: "accounting", input: autoInput,
  handler: async ({ ctx, input, tx }) => {
    const key = input.account === "3421" ? "customerId" : "supplierId";
    const open = await tx.journalLine.findMany({ where: { accountCode: input.account, lettering: null, NOT: { [key]: null } }, select: { id: true, debit: true, credit: true, customerId: true, supplierId: true } });
    const byThird = new Map<string, { ids: string[]; sum: Decimal }>();
    for (const l of open) {
      const t = (input.account === "3421" ? l.customerId : l.supplierId)!;
      const g = byThird.get(t) ?? { ids: [], sum: new Decimal(0) };
      g.ids.push(l.id); g.sum = g.sum.plus(l.debit.toString()).minus(l.credit.toString());
      byThird.set(t, g);
    }
    let count = 0;
    for (const [t, g] of byThird) if (g.ids.length >= 2 && g.sum.isZero()) { await letter(tx, ctx, input.account, t, g.ids); count++; }
    return { count };
  },
};

const unletterInput = z.object({ id: z.uuid() });
export const unletterSpec: ActionSpec<z.infer<typeof unletterInput>, { id: string }> = {
  permission: "accounting.lettering.update", module: "accounting", input: unletterInput,
  handler: async ({ ctx, input, tx }) => {
    const l = await tx.journalLettering.findUnique({ where: { id: input.id }, include: { lines: true } });
    if (!l) throw new ActionError("NOT_FOUND", "errors.notFound");
    await tx.journalLineLettering.deleteMany({ where: { letteringId: l.id } });
    await tx.journalLettering.delete({ where: { id: l.id } });
    await recordAudit(tx, ctx, { action: "lettering.delete", entity: "journal_lettering", entityId: l.id, before: { code: l.code, lines: l.lines.map((x) => x.lineId) } });
    return { id: l.id };
  },
};
