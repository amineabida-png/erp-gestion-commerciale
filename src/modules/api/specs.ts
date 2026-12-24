import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";

// Public read API keys (wave D). The key is shown once at creation; only its SHA-256 is stored, with a public prefix to
// find it. A key reads only the scopes chosen for it; it can be revoked at any time (never deleted: its calls stay logged).

export const API_SCOPES = ["customers", "products", "stock", "invoices"] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const MAX_ACTIVE_KEYS = 10;
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

export type ApiKeyRow = { id: string; name: string; prefix: string; scopes: string[]; createdAt: Date; lastUsedAt: Date | null; revokedAt: Date | null };
export type ApiCallRow = { id: string; keyName: string; method: string; path: string; status: number; ip: string | null; at: Date };

const empty = z.object({}) as unknown as z.ZodType<Record<string, never>>;

export const listApiKeysSpec: ActionSpec<Record<string, never>, { keys: ApiKeyRow[]; calls: ApiCallRow[] }> = {
  permission: "settings.api_keys.view", input: empty,
  handler: async ({ tx }) => {
    const keys = await tx.apiKey.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, name: true, prefix: true, scopes: true, createdAt: true, lastUsedAt: true, revokedAt: true } });
    const calls = await tx.apiCall.findMany({ orderBy: { at: "desc" }, take: 100, select: { id: true, method: true, path: true, status: true, ip: true, at: true, apiKey: { select: { name: true } } } });
    return { keys, calls: calls.map((c) => ({ id: c.id, keyName: c.apiKey.name, method: c.method, path: c.path, status: c.status, ip: c.ip, at: c.at })) };
  },
};

const createInput = z.object({
  name: z.string().trim().min(1, { message: "errors.required" }).max(80),
  scopes: z.preprocess((v) => (typeof v === "string" ? [v] : v), z.array(z.enum(API_SCOPES)).min(1, { message: "errors.api_scope_required" })),
});
export const createApiKeySpec: ActionSpec<z.output<typeof createInput>, { id: string; key: string }> = {
  permission: "settings.api_keys.create", input: createInput as unknown as z.ZodType<z.output<typeof createInput>>,
  handler: async ({ ctx, input, tx }) => {
    if ((await tx.apiKey.count({ where: { revokedAt: null } })) >= MAX_ACTIVE_KEYS) throw new ActionError("CONFLICT", "errors.api_too_many_keys");
    const prefix = randomBytes(6).toString("hex");
    const key = `erp_${prefix}_${randomBytes(24).toString("base64url")}`;
    const scopes = [...new Set(input.scopes)];
    const k = await tx.apiKey.create({ data: { tenantId: ctx.tenantId, name: input.name, prefix, hash: hashKey(key), scopes, createdBy: ctx.membershipId }, select: { id: true } });
    // The key itself is never written to the audit log.
    await recordAudit(tx, ctx, { action: "api_key.create", entity: "api_key", entityId: k.id, after: { name: input.name, prefix, scopes } });
    return { id: k.id, key };
  },
};

export const revokeApiKeySpec: ActionSpec<{ id: string }, { id: string }> = {
  permission: "settings.api_keys.delete", input: z.object({ id: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const k = await tx.apiKey.findUnique({ where: { id: input.id }, select: { name: true, revokedAt: true } });
    if (!k) throw new ActionError("NOT_FOUND", "errors.notFound");
    if (k.revokedAt) throw new ActionError("CONFLICT", "errors.api_key_revoked");
    await tx.apiKey.update({ where: { id: input.id }, data: { revokedAt: new Date(), revokedBy: ctx.membershipId } });
    await recordAudit(tx, ctx, { action: "api_key.revoke", entity: "api_key", entityId: input.id, before: { name: k.name } });
    return input;
  },
};
