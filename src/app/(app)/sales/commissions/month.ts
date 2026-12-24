import { casablancaToday } from "@/platform/fiscal/rates";

/** The month asked for (YYYY-MM), or the current month in Casablanca. */
export function monthParam(raw: string | undefined) {
  if (raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return raw;
  return casablancaToday().toISOString().slice(0, 7);
}

export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}
