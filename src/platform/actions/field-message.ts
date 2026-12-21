/**
 * A field error is a translation key; when it needs values, they travel with it as `key::{json}`
 * (fieldErrors stay plain strings across the server action boundary).
 */
export type FieldMessageParams = Record<string, string | number>;

const SEP = "::";

export function fieldMessage(key: string, params: FieldMessageParams): string {
  return `${key}${SEP}${JSON.stringify(params)}`;
}

export function decodeFieldMessage(s: string): { key: string; params: FieldMessageParams | undefined } {
  const i = s.indexOf(SEP);
  if (i < 0) return { key: s, params: undefined };
  try {
    return { key: s.slice(0, i), params: JSON.parse(s.slice(i + SEP.length)) as FieldMessageParams };
  } catch {
    return { key: s.slice(0, i), params: undefined };
  }
}
