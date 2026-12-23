import Decimal from "decimal.js";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { RequestContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/tenant";
import { seedDefaultSequences } from "@/platform/sequences/sequences";
import { postEntry, type EntryLine } from "./posting";

// Clôture d'un exercice (vague B) : l'exercice est verrouillé (plus aucune écriture à ses dates) et les soldes des
// comptes de bilan (classes 1 à 5) sont repris en à-nouveaux (journal AN) au premier jour de l'exercice suivant ;
// le résultat (produits − charges) est repris en 1191 (bénéfice) ou 1199 (perte), en attente d'affectation.
// Après une réouverture puis une nouvelle clôture, seuls les écarts sont repris (à-nouveaux complémentaires) :
// une écriture passée n'est jamais modifiée.

export const OPENING_SOURCE = "OPENING";
const DAY = 86_400_000;
const key = (account: string, customerId: string | null, supplierId: string | null) => `${account}|${customerId ?? ""}|${supplierId ?? ""}`;

async function nextFiscalYear(tx: Tx, tenantId: string, fy: { code: string; endDate: Date }) {
  const start = new Date(fy.endDate.getTime() + DAY);
  const existing = await tx.fiscalYear.findFirst({ where: { startDate: start } });
  if (existing) return existing;
  if (await tx.fiscalYear.findFirst({ where: { startDate: { lte: start }, endDate: { gte: start } } })) throw new ActionError("CONFLICT", "errors.fiscalYearOverlap");
  const end = new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate()) - DAY);
  let code = String(start.getUTCFullYear());
  if (await tx.fiscalYear.findFirst({ where: { code } })) code = `${code}-${start.getUTCMonth() + 1}`;
  const created = await tx.fiscalYear.create({ data: { tenantId, code, startDate: start, endDate: end } });
  await seedDefaultSequences(tx, tenantId, created.id);
  return created;
}

/** Clôture l'exercice et passe ses à-nouveaux dans l'exercice suivant (créé s'il n'existe pas). */
export async function closeFiscalYear(tx: Tx, ctx: RequestContext, fiscalYearId: string) {
  const fy = await tx.fiscalYear.findUnique({ where: { id: fiscalYearId } });
  if (!fy) throw new ActionError("NOT_FOUND", "errors.notFound");
  if (fy.status === "CLOSED") throw new ActionError("CONFLICT", "errors.fiscalYearClosed");
  if (await tx.fiscalYear.findFirst({ where: { status: "OPEN", startDate: { lt: fy.startDate } } })) throw new ActionError("CONFLICT", "errors.fiscalYearEarlierOpen");
  const next = await nextFiscalYear(tx, ctx.tenantId, fy);
  if (next.status === "CLOSED") throw new ActionError("CONFLICT", "errors.fiscalYearNextClosed");

  // Soldes de l'exercice par compte et par tiers (pour garder le détail clients et fournisseurs).
  const groups = await tx.journalLine.groupBy({ by: ["accountCode", "customerId", "supplierId"], where: { entry: { fiscalYearId: fy.id } }, _sum: { debit: true, credit: true } });
  const target = new Map<string, Decimal>();
  let result = new Decimal(0);
  for (const g of groups) {
    const b = new Decimal(g._sum.debit?.toString() ?? 0).minus(g._sum.credit?.toString() ?? 0);
    const cls = g.accountCode[0];
    if (cls === "6" || cls === "7") result = result.minus(b);
    else if ("12345".includes(cls)) { const k = key(g.accountCode, g.customerId, g.supplierId); target.set(k, (target.get(k) ?? new Decimal(0)).plus(b)); }
  }
  if (result.gt(0)) target.set(key("1191", null, null), (target.get(key("1191", null, null)) ?? new Decimal(0)).minus(result));
  if (result.lt(0)) target.set(key("1199", null, null), (target.get(key("1199", null, null)) ?? new Decimal(0)).minus(result));

  // Déjà repris lors d'une clôture précédente de cet exercice.
  const previous = await tx.journalEntry.findMany({ where: { fiscalYearId: next.id, sourceId: fy.id, sourceType: { startsWith: OPENING_SOURCE } }, include: { lines: true } });
  for (const e of previous) for (const l of e.lines) {
    const k = key(l.accountCode, l.customerId, l.supplierId);
    target.set(k, (target.get(k) ?? new Decimal(0)).minus(l.debit.toString()).plus(l.credit.toString()));
  }
  const label = previous.length ? `À-nouveaux complémentaires de l'exercice ${fy.code}` : `À-nouveaux de l'exercice ${fy.code}`;
  const lines: EntryLine[] = [...target.entries()].filter(([, b]) => !b.isZero()).sort(([a], [b]) => a.localeCompare(b)).map(([k, b]) => {
    const [account, customerId, supplierId] = k.split("|");
    return { account, label, debit: b.gt(0) ? b : 0, credit: b.lt(0) ? b.neg() : 0, customerId: customerId || null, supplierId: supplierId || null };
  });
  let opening: { id: string; number: string } | null = null;
  if (lines.length >= 2) {
    opening = await postEntry(tx, {
      tenantId: ctx.tenantId, journal: "AN", date: next.startDate, label,
      sourceType: previous.length ? `${OPENING_SOURCE}_${previous.length + 1}` : OPENING_SOURCE, sourceId: fy.id, lines,
    });
  }
  const after = await tx.fiscalYear.update({ where: { id: fy.id }, data: { status: "CLOSED", closedAt: new Date() } });
  await recordAudit(tx, ctx, { action: "fiscal_year.close", entity: "fiscal_year", entityId: fy.id, before: fy, after: { ...after, result: result.toFixed(2), opening: opening?.number ?? null, next: next.code } });
  return { id: fy.id, result: result.toFixed(2), openingNumber: opening?.number ?? null, nextFiscalYearId: next.id };
}

/** Réouverture (administrateur) : possible tant que l'exercice suivant n'est pas clôturé. */
export async function reopenFiscalYear(tx: Tx, ctx: RequestContext, fiscalYearId: string) {
  const fy = await tx.fiscalYear.findUnique({ where: { id: fiscalYearId } });
  if (!fy) throw new ActionError("NOT_FOUND", "errors.notFound");
  if (fy.status !== "CLOSED") throw new ActionError("CONFLICT", "errors.fiscalYearNotClosed");
  if (await tx.fiscalYear.findFirst({ where: { status: "CLOSED", startDate: { gt: fy.startDate } } })) throw new ActionError("CONFLICT", "errors.fiscalYearLaterClosed");
  const after = await tx.fiscalYear.update({ where: { id: fy.id }, data: { status: "OPEN" } });
  await recordAudit(tx, ctx, { action: "fiscal_year.reopen", entity: "fiscal_year", entityId: fy.id, before: fy, after });
  return { id: fy.id };
}
