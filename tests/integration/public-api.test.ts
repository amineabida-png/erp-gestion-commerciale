import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createApiKeySpec, listApiKeysSpec, revokeApiKeySpec } from "@/modules/api/specs";
import { handleApiRequest } from "@/modules/api/public";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany, validatedInvoice } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
let B: Awaited<ReturnType<typeof salesCompany>>;
const call = (resource: string, key: string | null, query = "") => handleApiRequest(resource, { method: "GET", authorization: key ? `Bearer ${key}` : null, params: new URLSearchParams(query), ip: "198.51.100.7" });
type Page = { data: Record<string, unknown>[]; page: number; pageSize: number; total: number };

beforeAll(async () => {
  A = await salesCompany();
  B = await salesCompany();
  await validatedInvoice(A.ctx, A.customer, A.product);
});

describe("API publique en lecture", () => {
  it("clé affichée une seule fois, seule son empreinte est conservée ; lecture des données de l'entreprise seulement", async () => {
    const { id, key } = dataOf(await runAction(createApiKeySpec, A.ctx, { name: "Site web spécimen", scopes: ["customers", "products", "invoices"] }));
    expect(key).toMatch(/^erp_[0-9a-f]{12}_[A-Za-z0-9_-]{32}$/);
    const row = await platformDb.apiKey.findUniqueOrThrow({ where: { id } });
    expect(row.hash).not.toContain(key);
    expect(JSON.stringify(await platformDb.auditLog.findMany({ where: { tenantId: A.tenantId, entityId: id } }))).not.toContain(key);

    const customers = await call("customers", key);
    expect(customers.status).toBe(200);
    const body = customers.body as Page;
    expect(body.total).toBe(1);
    expect(body.data[0]).toMatchObject({ id: A.customer, name: "Client Comptant" });
    const products = (await call("products", key)).body as Page;
    expect(products.data[0]).toMatchObject({ reference: "CIM-35", salePriceHt: "80.00" });
    expect(products.data[0]).not.toHaveProperty("purchasePriceHt");
    const invoices = (await call("invoices", key, "pageSize=1&page=1")).body as Page;
    expect([invoices.total, invoices.pageSize, invoices.data[0].totalTtc]).toEqual([1, 1, "960.00"]);
    // Jamais les données d'une autre entreprise.
    expect(JSON.stringify(body)).not.toContain(B.customer);
  });

  it("refus : sans clé, clé fausse, hors de ses droits, ressource inconnue, clé révoquée ; appels journalisés", async () => {
    const { id, key } = dataOf(await runAction(createApiKeySpec, A.ctx, { name: "Stock seulement", scopes: ["stock"] }));
    expect((await call("customers", null)).status).toBe(401);
    expect((await call("customers", key.slice(0, -1) + (key.endsWith("A") ? "B" : "A"))).status).toBe(401);
    expect((await call("customers", key)).status).toBe(403);
    expect((await call("orders", key)).status).toBe(404);
    expect((await call("stock", key)).status).toBe(200);
    const logs = await platformDb.apiCall.findMany({ where: { apiKeyId: id }, orderBy: { at: "asc" } });
    expect(logs.map((l) => [l.path, l.status])).toEqual([["/api/v1/customers", 403], ["/api/v1/orders", 404], ["/api/v1/stock", 200]]);
    expect(logs[0].ip).toBe("198.51.100.7");
    dataOf(await runAction(revokeApiKeySpec, A.ctx, { id }));
    expect((await call("stock", key)).status).toBe(401);
    expect(msg(await runAction(revokeApiKeySpec, A.ctx, { id }))).toBe("errors.api_key_revoked");
    const list = dataOf(await runAction(listApiKeysSpec, A.ctx, {}));
    expect(list.keys.find((k) => k.id === id)?.revokedAt).toBeInstanceOf(Date);
    expect(list.calls.length).toBeGreaterThanOrEqual(3);
    // Le journal des appels ne se modifie pas.
    await expect(platformDb.apiCall.update({ where: { id: logs[0].id }, data: { status: 200 } })).rejects.toThrow();
  });

  it("droits : seul l'administrateur crée ou révoque une clé ; le directeur général les consulte", async () => {
    const gm = await memberContext(A.tenantId, "general_manager");
    expect((await runAction(listApiKeysSpec, gm.ctx, {})).ok).toBe(true);
    expect(code(await runAction(createApiKeySpec, gm.ctx, { name: "x", scopes: ["stock"] }))).toBe("FORBIDDEN");
    const r = await runAction(createApiKeySpec, A.ctx, { name: "Sans droit", scopes: [] });
    expect(r.ok ? null : r.error.fieldErrors?.scopes).toEqual(["errors.api_scope_required"]);
  });
});

describe("isolation des clés d'API", () => {
  it("sans préfixe déclaré, aucune clé n'est visible hors de son entreprise ; avec un préfixe, seulement celle-là", async () => {
    const { appDb } = await import("@/platform/db/client");
    const { withTenant } = await import("@/platform/db/tenant");
    const a = dataOf(await runAction(createApiKeySpec, A.ctx, { name: "A", scopes: ["stock"] }));
    const prefix = (await platformDb.apiKey.findUniqueOrThrow({ where: { id: a.id } })).prefix;
    expect(await appDb.$transaction((tx) => tx.apiKey.count())).toBe(0);
    expect(await withTenant({ tenantId: B.tenantId, userId: null }, (tx) => tx.apiKey.count({ where: { id: a.id } }))).toBe(0);
    const seen = await appDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.api_key_prefix', ${prefix}, true)`;
      return tx.apiKey.findMany({ select: { id: true } });
    });
    expect(seen).toEqual([{ id: a.id }]);
  });
});

describe("limite d'appels", () => {
  it("au-delà de 120 appels par minute : 429, et les appels refusés ne remplissent pas le journal", async () => {
    const { id, key } = dataOf(await runAction(createApiKeySpec, A.ctx, { name: "Rafale", scopes: ["stock"] }));
    for (let i = 0; i < 120; i++) expect((await call("orders", key)).status).toBe(404);
    for (let i = 0; i < 5; i++) {
      const r = await call("stock", key);
      expect([r.status, r.headers?.["retry-after"]]).toEqual([429, "60"]);
    }
    expect(await platformDb.apiCall.count({ where: { apiKeyId: id } })).toBe(120);
  }, 60_000);
});
