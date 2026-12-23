import Decimal from "decimal.js";
import type { Locale } from "./config";

/**
 * Amount in dirhams written in full, in the document's language (French, Arabic or English), for the
 * « arrêté à la somme de » line of quotes, orders, invoices, credit notes and receipts. Centimes are written too.
 */
export function amountInWords(value: Decimal.Value, locale: Locale): string {
  const cents = new Decimal(value).abs().toDecimalPlaces(2).times(100).toNumber();
  const dh = Math.floor(cents / 100);
  const c = cents % 100;
  return locale === "ar" ? arabic(dh, c) : locale === "en" ? english(dh, c) : french(dh, c);
}

/** Groups of three digits, lowest first: 2 500 000 → [0, 500, 2]. */
const groups = (n: number) => {
  const g: number[] = [];
  do { g.push(n % 1000); n = Math.floor(n / 1000); } while (n > 0);
  return g;
};

// ── Français (orthographe traditionnelle : vingt et un, quatre-vingts, deux cents, mille invariable) ──
const FR_UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const FR_TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];

/** `last`: nothing follows (quatre-vingts and deux cents keep their s only then, or before million). */
function fr100(n: number, last: boolean): string {
  if (n < 20) return FR_UNITS[n];
  const t = Math.floor(n / 10), u = n % 10;
  if (t === 7 || t === 9) return `${t === 7 ? "soixante" : "quatre-vingt"}${t === 7 && u === 1 ? " et " : "-"}${FR_UNITS[10 + u]}`;
  if (t === 8) return u === 0 ? (last ? "quatre-vingts" : "quatre-vingt") : `quatre-vingt-${FR_UNITS[u]}`;
  return u === 0 ? FR_TENS[t] : u === 1 ? `${FR_TENS[t]} et un` : `${FR_TENS[t]}-${FR_UNITS[u]}`;
}

function fr1000(n: number, last: boolean): string {
  const h = Math.floor(n / 100), r = n % 100;
  const hundred = h === 0 ? "" : h === 1 ? "cent" : `${FR_UNITS[h]} cent${r === 0 && last ? "s" : ""}`;
  return [hundred, r ? fr100(r, last) : ""].filter(Boolean).join(" ");
}

function frNumber(n: number): string {
  if (n === 0) return "zéro";
  const g = groups(n);
  const parts: string[] = [];
  for (let i = g.length - 1; i >= 0; i--) {
    const v = g[i];
    if (!v) continue;
    if (i === 0) parts.push(fr1000(v, true));
    else if (i === 1) parts.push(v === 1 ? "mille" : `${fr1000(v, false)} mille`);
    else parts.push(`${fr1000(v, true)} ${i === 2 ? "million" : "milliard"}${v > 1 ? "s" : ""}`);
  }
  return parts.join(" ");
}

function french(dh: number, c: number): string {
  // « un million de dirhams » : de when the amount ends on million(s) or milliard(s).
  const de = dh >= 1_000_000 && dh % 1_000_000 === 0 ? "de " : "";
  const main = `${frNumber(dh)} ${de}${dh < 2 ? "dirham" : "dirhams"}`;
  return c ? `${main} et ${fr100(c, true)} ${c > 1 ? "centimes" : "centime"}` : main;
}

// ── English (British usage: "and" after hundreds and before a last group under one hundred) ──
const EN_ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const EN_SCALES = ["", "thousand", "million", "billion"];

const en100 = (n: number) => (n < 20 ? EN_ONES[n] : `${EN_TENS[Math.floor(n / 10)]}${n % 10 ? `-${EN_ONES[n % 10]}` : ""}`);
function en1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${EN_ONES[h]} hundred` : "", r ? `${h ? "and " : ""}${en100(r)}` : ""].filter(Boolean).join(" ");
}
function enNumber(n: number): string {
  if (n === 0) return "zero";
  const g = groups(n);
  const parts: string[] = [];
  for (let i = g.length - 1; i >= 0; i--) {
    if (!g[i]) continue;
    if (i === 0 && g[i] < 100 && g.length > 1) parts.push(`and ${en100(g[i])}`);
    else parts.push(`${en1000(g[i])}${EN_SCALES[i] ? ` ${EN_SCALES[i]}` : ""}`);
  }
  return parts.join(" ");
}
function english(dh: number, c: number): string {
  const main = `${enNumber(dh)} ${dh === 1 ? "dirham" : "dirhams"}`;
  return c ? `${main} and ${en100(c)} ${c === 1 ? "centime" : "centimes"}` : main;
}

// ── العربية (المعدود مذكر: ثلاثة دراهم، أحد عشر درهمًا، مائة درهم؛ المثنى المضاف: مائتا درهم، ألفا درهم) ──
const AR_ONES = ["صفر", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة"];
const AR_TEENS = ["", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
const AR_TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const AR_HUNDREDS = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];
/** [one, two, 3 to 10, 11 and more] */
const AR_SCALES: [string, string, string, string][] = [
  ["", "", "", ""],
  ["ألف", "ألفان", "آلاف", "ألف"],
  ["مليون", "مليونان", "ملايين", "مليون"],
  ["مليار", "ملياران", "مليارات", "مليار"],
];

function ar100(n: number): string {
  if (n <= 10) return AR_ONES[n];
  if (n < 20) return AR_TEENS[n - 10];
  const u = n % 10;
  return u ? `${AR_ONES[u]} و${AR_TENS[Math.floor(n / 10)]}` : AR_TENS[Math.floor(n / 10)];
}
const ar1000 = (n: number) => [AR_HUNDREDS[Math.floor(n / 100)], n % 100 ? ar100(n % 100) : ""].filter(Boolean).join(" و");
/** Plural form after a number: 3 to 10 → plural, 11 to 99 → singular accusative, else singular. */
const arForm = (n: number, f: [string, string, string, string]) => {
  const last2 = n % 100;
  return last2 >= 3 && last2 <= 10 ? f[2] : last2 >= 11 ? f[3] : f[0];
};

function arNumber(n: number): string {
  const g = groups(n);
  const parts: string[] = [];
  for (let i = g.length - 1; i >= 0; i--) {
    const v = g[i];
    if (!v) continue;
    if (i === 0) parts.push(ar1000(v));
    else if (v === 1) parts.push(AR_SCALES[i][0]);
    else if (v === 2) parts.push(AR_SCALES[i][1]);
    else parts.push(`${ar1000(v)} ${arForm(v, AR_SCALES[i])}`);
  }
  return parts.join(" و");
}

/** Counted noun (dirham or centime) with its number, in the usual order of Moroccan documents. */
function arCount(n: number, f: [string, string, string, string]): string {
  if (n === 0) return `صفر ${f[0]}`;
  if (n === 1) return `${f[0]} واحد`;
  if (n === 2) return f[1];
  // A dual right before the noun loses its nūn (مائتا درهم، ألفا درهم).
  const words = arNumber(n).replace(/(مائتا|ألفا|مليونا|مليارا)ن$/, "$1");
  return `${words} ${arForm(n, f)}`;
}

function arabic(dh: number, c: number): string {
  const main = arCount(dh, ["درهم", "درهمان", "دراهم", "درهمًا"]);
  return c ? `${main} و${arCount(c, ["سنتيم", "سنتيمان", "سنتيمات", "سنتيمًا"])}` : main;
}
