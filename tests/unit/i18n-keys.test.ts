import { describe, expect, it } from "vitest";
import fr from "../../messages/fr.json";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

type Tree = { [k: string]: string | Tree };
function flatten(tree: Tree, prefix = ""): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") acc[key] = v;
    else Object.assign(acc, flatten(v, key));
    return acc;
  }, {});
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)[},]/g)].map((m) => m[1]).sort();

const files = { fr: flatten(fr as Tree), ar: flatten(ar as Tree), en: flatten(en as Tree) };

describe("messages fr/ar/en", () => {
  it("les trois fichiers ont exactement les mêmes clés", () => {
    const keys = Object.keys(files.fr).sort();
    expect(Object.keys(files.ar).sort()).toEqual(keys);
    expect(Object.keys(files.en).sort()).toEqual(keys);
  });
  it("aucune valeur vide", () => {
    for (const [lang, msgs] of Object.entries(files))
      for (const [k, v] of Object.entries(msgs)) expect(v.trim(), `${lang}:${k}`).not.toBe("");
  });
  it("les variables {x} sont les mêmes dans les trois langues", () => {
    for (const k of Object.keys(files.fr)) {
      expect(placeholders(files.ar[k]), `ar:${k}`).toEqual(placeholders(files.fr[k]));
      expect(placeholders(files.en[k]), `en:${k}`).toEqual(placeholders(files.fr[k]));
    }
  });
  it("aucun nom de clé ne contient de point (next-intl les lit comme des niveaux)", () => {
    const names = (tree: Tree): string[] => Object.entries(tree).flatMap(([k, v]) => [k, ...(typeof v === "string" ? [] : names(v))]);
    for (const tree of [fr, ar, en]) expect(names(tree as Tree).filter((k) => k.includes("."))).toEqual([]);
  });
});
