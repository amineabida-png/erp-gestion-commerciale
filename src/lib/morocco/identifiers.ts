import { z } from "zod";

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

/** Removes spaces, dots and dashes; converts Arabic-Indic digits to 0-9. */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(EASTERN_ARABIC_INDIC.indexOf(d)))
    .replace(/[\s.\-]/g, "");
}

// ICE: Identifiant Commun de l'Entreprise — 15 digits. Only the format is checked:
// no official source for a checksum algorithm was found (see docs/conformite).
export const iceSchema = z
  .string()
  .transform(normalizeDigits)
  .pipe(z.string().regex(/^\d{15}$/, { message: "errors.ice_length" }));
