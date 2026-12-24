/** CSV for spreadsheets: UTF-8 with BOM, ";" separator (French locale), formula-like text neutralised. */
export function buildCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (c: string | number | null | undefined) => {
    if (c === null || c === undefined) return "";
    let s = String(c);
    if (typeof c === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** Parses CSV text (";" or "," detected on the first line, quotes, UTF-8 BOM); rows of trimmed text. */
export function parseCsv(text: string, maxRows = 5000): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur.trim()); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cur.trim()); cur = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      if (rows.length > maxRows + 1) throw new Error("too_many_rows");
    } else cur += ch;
  }
  row.push(cur.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}
