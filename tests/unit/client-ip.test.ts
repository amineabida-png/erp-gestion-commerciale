import { describe, expect, it } from "vitest";
import { trustedClientIp } from "@/platform/security/client-ip";
import { assertProductionEnv } from "@/platform/security/env";

const h = (o: Record<string, string>) => new Headers(o);

describe("adresse IP du client", () => {
  it("préfère X-Real-IP (posé par le proxy) à tout X-Forwarded-For fourni par le client", () => {
    expect(trustedClientIp(h({ "x-real-ip": "41.250.1.2", "x-forwarded-for": "6.6.6.6" }))).toBe("41.250.1.2");
  });
  it("sans X-Real-IP, prend le DERNIER élément de X-Forwarded-For (ajouté par le proxy), jamais le premier", () => {
    expect(trustedClientIp(h({ "x-forwarded-for": "6.6.6.6, 41.250.1.2" }))).toBe("41.250.1.2");
  });
  it("ignore une valeur qui n'est pas une adresse IP", () => {
    expect(trustedClientIp(h({ "x-real-ip": "<script>", "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(trustedClientIp(h({ "x-forwarded-for": "pas-une-ip" }))).toBeNull();
  });
  it("renvoie null sans en-tête", () => expect(trustedClientIp(h({}))).toBeNull());
});

describe("variables obligatoires en production", () => {
  const ok = { NODE_ENV: "production", BETTER_AUTH_SECRET: "x".repeat(32), BETTER_AUTH_URL: "https://erp.example.ma", APP_URL: "https://erp.example.ma" };
  it("accepte une configuration complète en https", () => expect(() => assertProductionEnv(ok)).not.toThrow());
  it("refuse une variable manquante en production et la nomme", () => {
    expect(() => assertProductionEnv({ ...ok, APP_URL: "" })).toThrow(/APP_URL/);
    expect(() => assertProductionEnv({ ...ok, BETTER_AUTH_SECRET: "court" })).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => assertProductionEnv({ ...ok, BETTER_AUTH_URL: "http://erp.example.ma" })).toThrow(/BETTER_AUTH_URL/);
  });
  it("démarre sans email configuré (l'email est facultatif)", () => expect(() => assertProductionEnv({ ...ok, SMTP_URL: "" })).not.toThrow());
  it("ne contraint pas le développement", () => expect(() => assertProductionEnv({ NODE_ENV: "development" })).not.toThrow());
});
