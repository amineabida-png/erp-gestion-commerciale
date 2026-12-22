import { platformDb } from "./db";

/**
 * Audit row for an event on a user's own account (not tenant data: tenant_id is null, which erp_app cannot write
 * under RLS). Kept here so every use of the RLS-bypassing client stays under src/platform/admin.
 */
export async function recordAccountEvent(userId: string, action: "account.password_change"): Promise<void> {
  await platformDb.auditLog.create({ data: { tenantId: null, userId, action, entity: "user", entityId: userId } });
}
