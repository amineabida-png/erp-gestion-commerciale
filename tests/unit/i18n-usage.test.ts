import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import fr from "../../messages/fr.json";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

type Tree = { [k: string]: string | Tree };
const has = (tree: Tree, key: string) => {
  let node: string | Tree | undefined = tree;
  for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
  return node !== undefined;
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const full = path.join(dir, n);
    if (statSync(full).isDirectory()) return n === "generated" ? [] : sources(full);
    return /\.tsx?$/.test(n) ? [full] : [];
  });
}

/** Every literal key passed to a translator obtained from useTranslations/getTranslations. */
function usedKeys(): { file: string; key: string }[] {
  const out: { file: string; key: string }[] = [];
  for (const file of sources(path.join(process.cwd(), "src"))) {
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(/const (\w+) = (?:await )?(?:useTranslations|getTranslations)\((?:"([\w.]+)")?\)/g)) {
      const [, name, ns] = m;
      for (const k of code.matchAll(new RegExp(`\\b${name}\\("([\\w.]+)"`, "g"))) {
        out.push({ file: path.relative(process.cwd(), file), key: ns ? `${ns}.${k[1]}` : k[1] });
      }
    }
  }
  return out;
}

describe("clés de traduction utilisées dans le code", () => {
  const used = usedKeys();
  it("le scanner trouve des clés", () => expect(used.length).toBeGreaterThan(100));
  for (const [lang, tree] of [["fr", fr], ["ar", ar], ["en", en]] as const) {
    it(`toutes existent en ${lang}`, () => {
      expect(used.filter((u) => !has(tree as Tree, u.key)).map((u) => `${u.file}: ${u.key}`)).toEqual([]);
    });
  }
});
