import { z } from "zod";
import Decimal from "decimal.js";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import type { Tx } from "@/platform/db/tenant";

// Bilan et compte de produits et charges (CGNC, modèle normal, p. 161-166 : « Les masses, les rubriques et les postes
// qui composent le Bilan sont respectivement codifiés par un, deux ou trois chiffres dans les classes 1 à 5 du cadre
// comptable » ; le CPC dégage les résultats d'exploitation, financier, courant, non courant et avant impôts).
// Les états sont obtenus directement des écritures de l'exercice (à-nouveaux compris), sans retraitement.

type Bal = Map<string, Decimal>; // compte → débit − crédit

async function balancesOf(tx: Tx, fiscalYearId: string): Promise<Bal> {
  const rows = await tx.journalLine.groupBy({ by: ["accountCode"], where: { entry: { fiscalYearId } }, _sum: { debit: true, credit: true } });
  return new Map(rows.map((r) => [r.accountCode, new Decimal(r._sum.debit?.toString() ?? 0).minus(r._sum.credit?.toString() ?? 0)]));
}

/** Résultat de l'exercice : produits (classe 7) moins charges (classe 6). */
export function resultOf(bal: Bal): Decimal {
  let r = new Decimal(0);
  for (const [code, b] of bal) if (code[0] === "6" || code[0] === "7") r = r.minus(b);
  return r;
}

export const ACTIF_MASSES = [
  { key: "fixed", rubrics: ["21", "22", "23", "24/25", "27"] },
  { key: "current", rubrics: ["31", "34", "35", "37"] },
  { key: "cash", rubrics: ["51"] },
] as const;
export const PASSIF_MASSES = [
  { key: "permanent", rubrics: ["11", "13", "14", "15", "16", "17"] },
  { key: "current", rubrics: ["44", "45", "47"] },
  { key: "cash", rubrics: ["55"] },
] as const;

export type Amounts = { brut: string; amort: string; net: string };
export type BsLine = { code: string; label: Record<string, string> | null; brut: string; amort: string; net: string; postes: (Amounts & { code: string; label: Record<string, string> | null })[] };
export type BsMass = { key: string; lines: BsLine[]; brut: string; amort: string; net: string };

type Acc = { brut: Decimal; amort: Decimal };
const add = (m: Map<string, Map<string, Acc>>, rubric: string, poste: string, brut: Decimal, amort: Decimal) => {
  const r = m.get(rubric) ?? new Map<string, Acc>();
  const p = r.get(poste) ?? { brut: new Decimal(0), amort: new Decimal(0) };
  r.set(poste, { brut: p.brut.plus(brut), amort: p.amort.plus(amort) });
  m.set(rubric, r);
};
const rubricOf = (two: string) => (two === "24" || two === "25" ? "24/25" : two);

function buildBalanceSheet(bal: Bal) {
  const actif = new Map<string, Map<string, Acc>>(), passif = new Map<string, Map<string, Acc>>();
  const zero = new Decimal(0);
  for (const [code, b] of bal) {
    if (b.isZero()) continue;
    const cls = code[0], two = code.slice(0, 2), three = code.slice(0, 3);
    if (cls === "2" && (two === "28" || two === "29")) add(actif, rubricOf(`2${code[2]}`), `2${code.slice(2, 4)}`, zero, b.neg());
    else if (cls === "3" && two === "39") add(actif, `3${code[2]}`, `3${code.slice(2, 4)}`, zero, b.neg());
    else if (two === "59") add(actif, "51", "51", zero, b.neg());
    else if (cls === "2" || cls === "3") add(actif, rubricOf(two), three, b, zero);
    else if (cls === "5") { if (two === "55" || b.lt(0)) add(passif, "55", three, b.neg(), zero); else add(actif, "51", three, b, zero); }
    else if (cls === "1" || cls === "4") add(passif, two, three, b.neg(), zero);
  }
  return { actif, passif };
}

async function labels(tx: Tx, codes: string[]) {
  const rows = await tx.ledgerAccount.findMany({ where: { code: { in: codes } } });
  return new Map(rows.map((a) => [a.code, a.label as Record<string, string>]));
}

function masses(groups: Map<string, Map<string, Acc>>, def: readonly { key: string; rubrics: readonly string[] }[], lab: Map<string, Record<string, string>>): BsMass[] {
  const known = new Set(def.flatMap((d) => d.rubrics));
  const extra = [...groups.keys()].filter((k) => !known.has(k)).sort();
  return def.map((d, i) => {
    // Rubriques hors cadre (comptes 46, 48, 49…) : présentées dans la masse circulante de leur côté.
    const rubrics = [...d.rubrics, ...(i === 1 ? extra : [])];
    let tb = new Decimal(0), ta = new Decimal(0);
    const lines = rubrics.map((code) => {
      const postes = [...(groups.get(code)?.entries() ?? [])].sort(([a], [b]) => a.localeCompare(b)).map(([p, v]) => ({
        code: p, label: lab.get(p) ?? null, brut: v.brut.toFixed(2), amort: v.amort.toFixed(2), net: v.brut.minus(v.amort).toFixed(2),
      }));
      const brut = postes.reduce((a, p) => a.plus(p.brut), new Decimal(0)), amort = postes.reduce((a, p) => a.plus(p.amort), new Decimal(0));
      tb = tb.plus(brut); ta = ta.plus(amort);
      return { code, label: lab.get(code) ?? null, brut: brut.toFixed(2), amort: amort.toFixed(2), net: brut.minus(amort).toFixed(2), postes };
    });
    return { key: d.key, lines, brut: tb.toFixed(2), amort: ta.toFixed(2), net: tb.minus(ta).toFixed(2) };
  });
}

async function fiscalYearAndPrevious(tx: Tx, id: string) {
  const fy = await tx.fiscalYear.findUnique({ where: { id } });
  if (!fy) throw new ActionError("NOT_FOUND", "errors.notFound");
  const prev = await tx.fiscalYear.findFirst({ where: { endDate: { lt: fy.startDate } }, orderBy: { endDate: "desc" } });
  return { fy, prev };
}

const fyInput = z.object({ fiscalYearId: z.uuid() });
export type BalanceSheet = {
  fiscalYear: { id: string; code: string; startDate: Date; endDate: Date; status: string };
  actif: BsMass[]; passif: BsMass[]; result: string; totalActif: string; totalPassif: string;
  previous: { code: string; actif: Record<string, string>; passif: Record<string, string>; totalActif: string; totalPassif: string } | null;
};
function sheet(bal: Bal, lab: Map<string, Record<string, string>>) {
  const result = resultOf(bal);
  const { actif, passif } = buildBalanceSheet(bal);
  // Bilan présenté avant répartition : le résultat de l'exercice figure dans les capitaux propres (poste 119).
  if (!result.isZero()) add(passif, "11", "119", result, new Decimal(0));
  const a = masses(actif, ACTIF_MASSES, lab), p = masses(passif, PASSIF_MASSES, lab);
  const totalActif = a.reduce((s, m) => s.plus(m.net), new Decimal(0)), totalPassif = p.reduce((s, m) => s.plus(m.net), new Decimal(0));
  return { actif: a, passif: p, result, totalActif, totalPassif };
}
export const getBalanceSheetSpec: ActionSpec<z.infer<typeof fyInput>, BalanceSheet> = {
  permission: "accounting.entries.view", module: "accounting", input: fyInput,
  handler: async ({ input, tx }) => {
    const { fy, prev } = await fiscalYearAndPrevious(tx, input.fiscalYearId);
    const bal = await balancesOf(tx, fy.id);
    const prevBal = prev ? await balancesOf(tx, prev.id) : null;
    const codes = new Set<string>(["119", ...[...ACTIF_MASSES, ...PASSIF_MASSES].flatMap((m) => m.rubrics)]);
    for (const b of [bal, prevBal]) for (const c of b?.keys() ?? []) { codes.add(c.slice(0, 2)); codes.add(c.slice(0, 3)); codes.add(`${c[0]}${c[2] ?? ""}${c[3] ?? ""}`); }
    const lab = await labels(tx, [...codes]);
    const cur = sheet(bal, lab);
    let previous: BalanceSheet["previous"] = null;
    if (prev && prevBal) {
      const p = sheet(prevBal, lab);
      const flat = (ms: BsMass[]) => Object.fromEntries(ms.flatMap((m) => m.lines.flatMap((l) => [[l.code, l.net], ...l.postes.map((x) => [`${l.code}:${x.code}`, x.net])])));
      previous = { code: prev.code, actif: flat(p.actif), passif: flat(p.passif), totalActif: p.totalActif.toFixed(2), totalPassif: p.totalPassif.toFixed(2) };
    }
    return {
      fiscalYear: { id: fy.id, code: fy.code, startDate: fy.startDate, endDate: fy.endDate, status: fy.status },
      actif: cur.actif, passif: cur.passif, result: cur.result.toFixed(2), totalActif: cur.totalActif.toFixed(2), totalPassif: cur.totalPassif.toFixed(2), previous,
    };
  },
};

export const CPC_LAYOUT = [
  { key: "I", rubric: "71", sign: 1 }, { key: "II", rubric: "61", sign: -1 }, { key: "III", total: ["I", "-II"] },
  { key: "IV", rubric: "73", sign: 1 }, { key: "V", rubric: "63", sign: -1 }, { key: "VI", total: ["IV", "-V"] },
  { key: "VII", total: ["III", "VI"] },
  { key: "VIII", rubric: "75", sign: 1 }, { key: "IX", rubric: "65", sign: -1 }, { key: "X", total: ["VIII", "-IX"] },
  { key: "XI", total: ["VII", "X"] },
  { key: "XII", rubric: "67", sign: -1 },
  { key: "XIII", total: ["XI", "-XII"] },
] as const;
export type CpcRow = { key: string; rubric: string | null; total: boolean; amount: string; previous: string | null; postes: { code: string; label: Record<string, string> | null; amount: string; previous: string | null }[] };

function cpc(bal: Bal) {
  const postes = new Map<string, Decimal>();
  for (const [code, b] of bal) if (code[0] === "6" || code[0] === "7") {
    const p = code.slice(0, 3);
    postes.set(p, (postes.get(p) ?? new Decimal(0)).plus(code[0] === "7" ? b.neg() : b));
  }
  const rows = new Map<string, Decimal>();
  for (const l of CPC_LAYOUT) {
    if ("rubric" in l) rows.set(l.key, [...postes.entries()].filter(([p]) => p.startsWith(l.rubric)).reduce((a, [, v]) => a.plus(v), new Decimal(0)));
    else rows.set(l.key, l.total.reduce((a, t) => (t.startsWith("-") ? a.minus(rows.get(t.slice(1))!) : a.plus(rows.get(t)!)), new Decimal(0)));
  }
  return { postes, rows };
}

export const getIncomeStatementSpec: ActionSpec<z.infer<typeof fyInput>, { fiscalYear: BalanceSheet["fiscalYear"]; previousCode: string | null; rows: CpcRow[] }> = {
  permission: "accounting.entries.view", module: "accounting", input: fyInput,
  handler: async ({ input, tx }) => {
    const { fy, prev } = await fiscalYearAndPrevious(tx, input.fiscalYearId);
    const cur = cpc(await balancesOf(tx, fy.id));
    const old = prev ? cpc(await balancesOf(tx, prev.id)) : null;
    const lab = await labels(tx, [...new Set([...cur.postes.keys(), ...(old?.postes.keys() ?? [])])]);
    const rows = CPC_LAYOUT.map((l) => {
      const rubric = "rubric" in l ? l.rubric : null;
      const codes = rubric ? [...new Set([...cur.postes.keys(), ...(old?.postes.keys() ?? [])])].filter((p) => p.startsWith(rubric)).sort() : [];
      return {
        key: l.key, rubric, total: !rubric, amount: cur.rows.get(l.key)!.toFixed(2), previous: old ? old.rows.get(l.key)!.toFixed(2) : null,
        postes: codes.map((p) => ({ code: p, label: lab.get(p) ?? null, amount: (cur.postes.get(p) ?? new Decimal(0)).toFixed(2), previous: old ? (old.postes.get(p) ?? new Decimal(0)).toFixed(2) : null })),
      };
    });
    return { fiscalYear: { id: fy.id, code: fy.code, startDate: fy.startDate, endDate: fy.endDate, status: fy.status }, previousCode: prev?.code ?? null, rows };
  },
};

/** Exercices de l'entreprise (pour choisir l'exercice des états), du plus récent au plus ancien. */
export const listStatementYearsSpec: ActionSpec<Record<string, never>, BalanceSheet["fiscalYear"][]> = {
  permission: "accounting.entries.view", module: "accounting", input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => (await tx.fiscalYear.findMany({ orderBy: { startDate: "desc" } })).map((f) => ({ id: f.id, code: f.code, startDate: f.startDate, endDate: f.endDate, status: f.status })),
};
