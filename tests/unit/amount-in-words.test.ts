import { describe, expect, it } from "vitest";
import { amountInWords } from "@/platform/i18n/amount-in-words";

describe("montant en toutes lettres — français", () => {
  it.each([
    ["0", "zéro dirham"],
    ["1", "un dirham"],
    ["21", "vingt et un dirhams"],
    ["71", "soixante et onze dirhams"],
    ["77", "soixante-dix-sept dirhams"],
    ["80", "quatre-vingts dirhams"],
    ["81", "quatre-vingt-un dirhams"],
    ["91", "quatre-vingt-onze dirhams"],
    ["100", "cent dirhams"],
    ["200", "deux cents dirhams"],
    ["250", "deux cent cinquante dirhams"],
    ["1000", "mille dirhams"],
    ["2020", "deux mille vingt dirhams"],
    ["21000", "vingt et un mille dirhams"],
    ["80000", "quatre-vingt mille dirhams"],
    ["200000", "deux cent mille dirhams"],
    ["1000000", "un million de dirhams"],
    ["2500000", "deux millions cinq cent mille dirhams"],
    ["720.50", "sept cent vingt dirhams et cinquante centimes"],
    ["0.01", "zéro dirham et un centime"],
    ["1.5", "un dirham et cinquante centimes"],
  ])("%s → %s", (v, words) => expect(amountInWords(v, "fr")).toBe(words));
});

describe("montant en toutes lettres — anglais", () => {
  it.each([
    ["0", "zero dirhams"],
    ["1", "one dirham"],
    ["21", "twenty-one dirhams"],
    ["720.50", "seven hundred and twenty dirhams and fifty centimes"],
    ["2020", "two thousand and twenty dirhams"],
    ["1000000", "one million dirhams"],
    ["1234567.89", "one million two hundred and thirty-four thousand five hundred and sixty-seven dirhams and eighty-nine centimes"],
    ["0.01", "zero dirhams and one centime"],
  ])("%s → %s", (v, words) => expect(amountInWords(v, "en")).toBe(words));
});

describe("montant en toutes lettres — arabe", () => {
  it.each([
    ["0", "صفر درهم"],
    ["1", "درهم واحد"],
    ["2", "درهمان"],
    ["3", "ثلاثة دراهم"],
    ["10", "عشرة دراهم"],
    ["11", "أحد عشر درهمًا"],
    ["21", "واحد وعشرون درهمًا"],
    ["100", "مائة درهم"],
    ["200", "مائتا درهم"],
    ["720", "سبعمائة وعشرون درهمًا"],
    ["2000", "ألفا درهم"],
    ["2020", "ألفان وعشرون درهمًا"],
    ["3000", "ثلاثة آلاف درهم"],
    ["15000", "خمسة عشر ألف درهم"],
    ["1000000", "مليون درهم"],
    ["720.50", "سبعمائة وعشرون درهمًا وخمسون سنتيمًا"],
    ["0.25", "صفر درهم وخمسة وعشرون سنتيمًا"],
    ["5.01", "خمسة دراهم وسنتيم واحد"],
  ])("%s → %s", (v, words) => expect(amountInWords(v, "ar")).toBe(words));
});
