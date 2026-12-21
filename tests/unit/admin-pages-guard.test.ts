import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// Layouts are not re-run on every navigation (Next.js authentication guide): every admin page that reads platform data
// (BYPASSRLS) must check the Super Admin itself.
function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? pages(p) : f === "page.tsx" ? [p] : [];
  });
}

describe("pages de l'espace Super Admin", () => {
  it("chaque page appelle requirePlatformAdmin()", () => {
    const missing = pages(path.join("src", "app", "(admin)")).filter((p) => !/await requirePlatformAdmin\(\)/.test(readFileSync(p, "utf8")));
    expect(missing).toEqual([]);
  });
});
