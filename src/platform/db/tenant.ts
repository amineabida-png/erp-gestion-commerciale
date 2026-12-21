import type { Prisma } from "@/generated/prisma/client";
import { appDb } from "./client";

export type Tx = Prisma.TransactionClient;

export type TenantDbContext = { tenantId: string; userId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, label: string) {
  if (!UUID.test(value)) throw new Error(`${label} invalide`);
}

/**
 * Runs fn in one transaction where app.tenant_id (and app.user_id) are set,
 * so every RLS policy filters on that tenant. Settings are transaction-local.
 */
export async function withTenant<T>(ctx: TenantDbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  assertUuid(ctx.tenantId, "tenantId");
  if (ctx.userId) assertUuid(ctx.userId, "userId");
  return appDb.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${ctx.tenantId}, true), set_config('app.user_id', ${ctx.userId ?? ""}, true)`;
      return fn(tx);
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}

/** Sets only app.user_id: lists the user's memberships and tenants across companies. */
export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  assertUuid(userId, "userId");
  return appDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  });
}
