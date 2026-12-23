// Lecture d'un relevé bancaire exporté en CSV par la banque. Les banques marocaines exportent des formats différents :
// on reconnaît les colonnes par leur titre (date, libellé, référence, débit, crédit ou montant), avec « ; », « , » ou
// tabulation comme séparateur, des dates JJ/MM/AAAA ou AAAA-MM-JJ et des montants à virgule ou à point.

export type BankCsvLine = { date: string; label: string; reference: string | null; amount: string };
export type BankCsvResult = { lines: BankCsvLine[]; errors: { row: number; key: string }[] };

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function splitRow(row: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (quoted) {
      if (c === '"' && row[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

/** "1 234,56" / "1.234,56" / "1234.56" / "-12,5" → "1234.56" ; null si illisible. */
export function parseAmount(raw: string): string | null {
  let v = raw.replace(/[\s\u00a0]/g, "").replace(/(MAD|DH|DHS)$/i, "");
  if (!v) return "0.00";
  let neg = false;
  if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); }
  if (v.startsWith("-")) { neg = true; v = v.slice(1); } else if (v.startsWith("+")) v = v.slice(1);
  if (v.includes(",") && v.includes(".")) v = v.lastIndexOf(",") > v.lastIndexOf(".") ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, "");
  else if (v.includes(",")) v = v.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  return `${neg && n !== 0 ? "-" : ""}${n.toFixed(2)}`;
}

/** JJ/MM/AAAA, JJ-MM-AAAA, JJ.MM.AAAA ou AAAA-MM-JJ → AAAA-MM-JJ ; null si date invalide. */
export function parseDate(raw: string): string | null {
  const v = raw.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v))) { d = +r[1]; m = +r[2]; y = r[3].length === 2 ? 2000 + +r[3] : +r[3]; }
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

type Columns = { date: number; label: number; reference: number; debit: number; credit: number; amount: number };

function findColumns(header: string[]): Columns | null {
  const h = header.map(norm);
  const find = (...keys: RegExp[]) => h.findIndex((c) => keys.some((k) => k.test(c)));
  const cols: Columns = {
    date: find(/^date( d'?operation| operation| comptable)?$/, /^date/),
    label: find(/libelle/, /designation/, /description/, /^operation$/, /^label/),
    reference: find(/^ref/, /reference/, /n° ?piece/),
    debit: find(/^debit/),
    credit: find(/^credit/),
    amount: find(/^montant/, /^amount/),
  };
  if (cols.date < 0 || cols.label < 0) return null;
  if (cols.amount < 0 && (cols.debit < 0 || cols.credit < 0)) return null;
  return cols;
}

export const BANK_CSV_MAX_LINES = 5000;

export function parseBankCsv(text: string): BankCsvResult {
  const rows = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).filter((r) => r.trim() !== "");
  if (rows.length < 2) return { lines: [], errors: [{ row: 1, key: "errors.bank_csv_empty" }] };
  const first = rows[0];
  const sep = [";", "\t", ","].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const cols = findColumns(splitRow(first, sep));
  if (!cols) return { lines: [], errors: [{ row: 1, key: "errors.bank_csv_columns" }] };
  const lines: BankCsvLine[] = [];
  const errors: BankCsvResult["errors"] = [];
  for (const [i, row] of rows.slice(1).entries()) {
    if (lines.length >= BANK_CSV_MAX_LINES) { errors.push({ row: i + 2, key: "errors.bank_csv_too_long" }); break; }
    const c = splitRow(row, sep);
    const date = parseDate(c[cols.date] ?? "");
    if (!date) { errors.push({ row: i + 2, key: "errors.bank_csv_date" }); continue; }
    let amount: string | null;
    if (cols.amount >= 0) amount = parseAmount(c[cols.amount] ?? "");
    else {
      const d = parseAmount(c[cols.debit] ?? ""), cr = parseAmount(c[cols.credit] ?? "");
      amount = d === null || cr === null ? null : (Number(cr) - Math.abs(Number(d))).toFixed(2);
    }
    if (amount === null) { errors.push({ row: i + 2, key: "errors.bank_csv_amount" }); continue; }
    if (Number(amount) === 0) continue; // ligne de solde ou de titre intermédiaire
    const label = (c[cols.label] ?? "").slice(0, 200);
    const reference = cols.reference >= 0 && c[cols.reference] ? c[cols.reference].slice(0, 100) : null;
    lines.push({ date, label: label || "—", reference, amount });
  }
  return { lines, errors };
}
