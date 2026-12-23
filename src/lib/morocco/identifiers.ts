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

const digits = (max: number, key: string) =>
  z.string().transform(normalizeDigits).pipe(z.string().regex(new RegExp(`^\\d{1,${max}}$`), { message: key }));

/** Identifiant fiscal (IF). */
export const ifSchema = digits(10, "errors.if_format");
/** Taxe professionnelle (TP, ex-patente). */
export const tpSchema = digits(10, "errors.tp_format");
/** Numéro d'affiliation CNSS. */
export const cnssSchema = digits(10, "errors.cnss_format");

/** Registre du commerce : numéro + ville du tribunal d'immatriculation. */
export const rcSchema = z.object({
  number: digits(10, "errors.rc_format"),
  city: z.string().trim().min(2, { message: "errors.required" }).max(80),
});

/** Moroccan phone, normalised to +212XXXXXXXXX (9 national digits). */
export const phoneMaSchema = z
  .string()
  .transform((s) => normalizeDigits(s).replace(/[()]/g, ""))
  .transform((s) => s.replace(/^00212/, "+212").replace(/^0(?=\d{9}$)/, "+212"))
  .pipe(z.string().regex(/^\+212\d{9}$/, { message: "errors.phone_format" }));

/** Moroccan RIB: 24 digits (bank, city, account, key); spaces and dashes typed by the user are dropped. */
export const ribSchema = z.string().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{24}$/, { message: "errors.rib_format" }));
