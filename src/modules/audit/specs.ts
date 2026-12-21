import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";

export const AUDIT_PAGE_SIZE = 50;

export type AuditRow = { id: string; at: Date; action: string; entity: string; entityId: string | null; userName: string | null; userEmail: string | null; ip: string | null; support: boolean };

export const listAuditSpec: ActionSpec<{ page: number }, { rows: AuditRow[]; total: number }> = {
  permission: "audit.logs.view",
  input: z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) }) as unknown as z.ZodType<{ page: number }>,
  handler: async ({ ctx, input, tx }) => {
    // Sequential: one transaction = one connection (concurrent queries on it are deprecated in pg).
    const total = await tx.auditLog.count({ where: { tenantId: ctx.tenantId } });
    const logs = await tx.auditLog.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { at: "desc" },
      skip: (input.page - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
    });
    const userIds = [...new Set(logs.map((l) => l.userId).filter((x): x is string => !!x))];
    const users = userIds.length ? await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [];
    return {
      total,
      rows: logs.map((l) => {
        const u = users.find((x) => x.id === l.userId);
        return { id: l.id, at: l.at, action: l.action, entity: l.entity, entityId: l.entityId, userName: u?.name ?? null, userEmail: u?.email ?? null, ip: l.ip, support: l.support };
      }),
    };
  },
};

export const exportAuditSpec: ActionSpec<Record<string, never>, string> = {
  permission: "audit.logs.export",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) => {
    const logs = await tx.auditLog.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { at: "desc" }, take: 50_000 });
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? "" : String(v);
      // Neutralise spreadsheet formulas (CSV injection) and quote every field.
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ["date", "action", "entity", "entity_id", "user_id", "ip", "support"].map(esc).join(";");
    const lines = logs.map((l) => [l.at.toISOString(), l.action, l.entity, l.entityId, l.userId, l.ip, l.support ? "oui" : "non"].map(esc).join(";"));
    return "\uFEFF" + [header, ...lines].join("\r\n");
  },
};
