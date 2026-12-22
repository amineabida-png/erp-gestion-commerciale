import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// In production the ERP lives in its own schema (erp_gestion) of a SHARED database whose "public" schema belongs to
// another application. A migration must never name the public schema: it would read, grant or create objects there.
describe("migrations indépendantes du schéma", () => {
  it("aucune migration ne nomme le schéma public (hors pseudo-rôle PUBLIC des REVOKE)", () => {
    const offenders: string[] = [];
    for (const dir of readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const sql = readFileSync(`prisma/migrations/${dir.name}/migration.sql`, "utf8")
        .split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
      for (const m of sql.matchAll(/.*\bpublic\b.*/gi)) {
        if (!/FROM PUBLIC\s*;/.test(m[0])) offenders.push(`${dir.name}: ${m[0].trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
