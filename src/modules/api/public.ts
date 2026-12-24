import { timingSafeEqual } from "node:crypto";
import { appDb } from "@/platform/db/client";
import { withTenant, type Tx } from "@/platform/db/tenant";
import { loadTenantStatus } from "@/platform/tenancy/status";
import { isModuleEnabled, type ModuleKey } from "@/platform/tenancy/modules";
import { hitRateLimit } from "@/platform/security/rate-limit";
import { API_SCOPES, hashKey, type ApiScope } from "./specs";

// Public read API (wave D): GET /api/v1/{customers|products|stock|invoices}?page=1&pageSize=50.
// Authorization: Bearer erp_<prefix>_<secret>. Every call made with a known key is logged (status included), except
// calls refused by the rate limit.
// Costs and margins are never exposed. 120 calls per minute and per key.

export const RATE_PER_MINUTE = 120;
const MODULE: Record<ApiScope, ModuleKey> = { customers: "crm", products: "catalog", stock: "inventory", invoices: "sales" };

export type ApiResult = { status: number; body: unknown; headers?: Record<string, string> };
type Key = { id: string; tenantId: string; scopes: string[] };

const err = (status: number, code: string, message: string): ApiResult => ({ status, body: { error: { code, message } } });

async function findKey(authorization: string | null): Promise<Key | null> {
  const m = /^Bearer\s+(erp_([0-9a-f]{12})_[A-Za-z0-9_-]{32})$/.exec(authorization?.trim() ?? "");
  if (!m) return null;
  // The RLS policy api_key_prefix_lookup shows only the row of the declared prefix (no tenant is known yet).
  const k = await appDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.api_key_prefix', ${m[2]}, true)`;
    return tx.apiKey.findUnique({ where: { prefix: m[2] }, select: { id: true, tenantId: true, scopes: true, hash: true, revokedAt: true } });
  });
  if (!k || k.revokedAt) return null;
  const a = Buffer.from(hashKey(m[1]), "hex"), b = Buffer.from(k.hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? { id: k.id, tenantId: k.tenantId, scopes: k.scopes } : null;
}

function paging(params: URLSearchParams) {
  const page = Math.max(1, Math.min(100_000, Number.parseInt(params.get("page") ?? "1", 10) || 1));
  const pageSize = Math.max(1, Math.min(100, Number.parseInt(params.get("pageSize") ?? "50", 10) || 50));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

const READERS: Record<ApiScope, (tx: Tx, p: ReturnType<typeof paging>) => Promise<{ data: unknown[]; total: number }>> = {
  customers: async (tx, p) => {
    const [rows, total] = await Promise.all([
      tx.customer.findMany({ orderBy: { code: "asc" }, skip: p.skip, take: p.pageSize, select: { id: true, code: true, kind: true, name: true, tradeName: true, ice: true, ifNumber: true, rcNumber: true, phone: true, email: true, billingAddress: true, billingCity: true, paymentTermDays: true, active: true, createdAt: true } }),
      tx.customer.count(),
    ]);
    return { data: rows, total };
  },
  products: async (tx, p) => {
    const [rows, total] = await Promise.all([
      tx.product.findMany({ orderBy: { reference: "asc" }, skip: p.skip, take: p.pageSize, select: { id: true, reference: true, name: true, kind: true, unit: true, vatCode: true, salePriceHt: true, barcode: true, active: true, category: { select: { name: true } } } }),
      tx.product.count(),
    ]);
    return { data: rows.map(({ category, salePriceHt, ...r }) => ({ ...r, salePriceHt: salePriceHt.toFixed(2), category: category?.name ?? null })), total };
  },
  stock: async (tx, p) => {
    const [rows, total] = await Promise.all([
      tx.stockLevel.findMany({ orderBy: [{ productId: "asc" }, { warehouseId: "asc" }], skip: p.skip, take: p.pageSize, select: { productId: true, warehouseId: true, quantity: true } }),
      tx.stockLevel.count(),
    ]);
    const [prods, whs] = await Promise.all([
      tx.product.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.productId))] } }, select: { id: true, reference: true, name: true, unit: true } }),
      tx.warehouse.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.warehouseId))] } }, select: { id: true, code: true, name: true } }),
    ]);
    const prod = new Map(prods.map((x) => [x.id, x])), wh = new Map(whs.map((x) => [x.id, x]));
    return { data: rows.map((r) => ({ productId: r.productId, reference: prod.get(r.productId)?.reference ?? null, name: prod.get(r.productId)?.name ?? null, unit: prod.get(r.productId)?.unit ?? null, warehouse: wh.get(r.warehouseId)?.code ?? null, warehouseName: wh.get(r.warehouseId)?.name ?? null, quantity: r.quantity.toString() })), total };
  },
  invoices: async (tx, p) => {
    const where = { status: "VALIDATED" as const, type: { in: ["INVOICE" as const, "CREDIT_NOTE" as const] } };
    const [rows, total] = await Promise.all([
      tx.salesDocument.findMany({ where, orderBy: [{ date: "desc" }, { number: "desc" }], skip: p.skip, take: p.pageSize, select: { id: true, type: true, number: true, date: true, dueDate: true, customerId: true, totalHt: true, totalVat: true, totalTtc: true, customer: { select: { code: true, name: true } } } }),
      tx.salesDocument.count({ where }),
    ]);
    return {
      data: rows.map((r) => ({ id: r.id, type: r.type, number: r.number, date: r.date.toISOString().slice(0, 10), dueDate: r.dueDate?.toISOString().slice(0, 10) ?? null, customerId: r.customerId, customerCode: r.customer.code, customerName: r.customer.name, totalHt: r.totalHt.toFixed(2), totalVat: r.totalVat.toFixed(2), totalTtc: r.totalTtc.toFixed(2) })),
      total,
    };
  },
};

/** Handles one API request; never throws for a client mistake (an error body with its status instead). */
export async function handleApiRequest(resource: string, req: { method: string; authorization: string | null; params: URLSearchParams; ip: string | null }): Promise<ApiResult> {
  const key = await findKey(req.authorization);
  if (!key) return err(401, "unauthorized", "Missing, invalid or revoked API key.");
  const path = `/api/v1/${resource.slice(0, 40)}`;
  const log = (status: number) => withTenant({ tenantId: key.tenantId, userId: null }, async (tx) => {
    await tx.apiCall.create({ data: { tenantId: key.tenantId, apiKeyId: key.id, method: req.method === "HEAD" ? "HEAD" : "GET", path, status, ip: req.ip } });
    await tx.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  });
  const done = async (r: ApiResult) => { await log(r.status); return r; };
  // Not logged: a key holder must not be able to fill the call log beyond the limit.
  if (!(await hitRateLimit(`api:${key.id}`, 60, RATE_PER_MINUTE))) return { ...err(429, "rate_limited", `At most ${RATE_PER_MINUTE} calls per minute.`), headers: { "retry-after": "60" } };
  if (!(API_SCOPES as readonly string[]).includes(resource)) return done(err(404, "not_found", "Unknown resource."));
  const scope = resource as ApiScope;
  if (!key.scopes.includes(scope)) return done(err(403, "forbidden_scope", `This key cannot read ${scope}.`));
  const p = paging(req.params);
  const out = await withTenant({ tenantId: key.tenantId, userId: null }, async (tx) => {
    const status = await loadTenantStatus(tx, key.tenantId);
    if (!status || status.status === "SUSPENDED") return "suspended" as const;
    if (!(await isModuleEnabled(tx, MODULE[scope]))) return "module_disabled" as const;
    return READERS[scope](tx, p);
  });
  if (out === "suspended") return done(err(403, "suspended", "The company account is suspended."));
  if (out === "module_disabled") return done(err(403, "module_disabled", "This module is not enabled for the company."));
  return done({ status: 200, body: { data: out.data, page: p.page, pageSize: p.pageSize, total: out.total } });
}
