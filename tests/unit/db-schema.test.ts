import { describe, expect, it } from "vitest";
import { dbSchemaFromEnv } from "@/platform/db/schema";

describe("schéma PostgreSQL de l'application", () => {
  it("vide → schéma par défaut de Prisma (public, en local)", () => {
    expect(dbSchemaFromEnv(undefined)).toBeUndefined();
    expect(dbSchemaFromEnv("")).toBeUndefined();
  });
  it("erp_gestion accepté (production sur l'instance partagée)", () => {
    expect(dbSchemaFromEnv("erp_gestion")).toBe("erp_gestion");
  });
  it("un nom invalide est refusé au démarrage", () => {
    expect(() => dbSchemaFromEnv('erp"; DROP SCHEMA public; --')).toThrow(/DATABASE_SCHEMA/);
    expect(() => dbSchemaFromEnv("Erp-Gestion")).toThrow(/DATABASE_SCHEMA/);
  });
});
