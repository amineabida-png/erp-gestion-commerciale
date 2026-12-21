import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError, DEFAULT_MESSAGE } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";

export const SUPPORT_DEFAULT_HOURS = 24;
export const SUPPORT_MAX_HOURS = 72;

export type SupportGrantStatus = "ACTIVE" | "EXPIRED" | "REVOKED";
export const grantStatus = (g: { expiresAt: Date; revokedAt: Date | null }, now = new Date()): SupportGrantStatus =>
  g.revokedAt ? "REVOKED" : g.expiresAt <= now ? "EXPIRED" : "ACTIVE";

/** The customer explicitly authorises platform support for a limited time (spec §10 ter). */
export const grantSupportAccessSpec: ActionSpec<{ hours: number }, { id: string; expiresAt: Date }> = {
  permission: "support.grants.create",
  input: z.object({ hours: z.coerce.number().int().min(1).max(SUPPORT_MAX_HOURS).default(SUPPORT_DEFAULT_HOURS) }) as unknown as z.ZodType<{ hours: number }>,
  handler: async ({ ctx, input, tx }) => {
    const g = await tx.supportGrant.create({
      data: { tenantId: ctx.tenantId, grantedByUserId: ctx.userId, expiresAt: new Date(Date.now() + input.hours * 3600_000) },
    });
    await recordAudit(tx, ctx, { action: "support.grant", entity: "support_grant", entityId: g.id, after: { hours: input.hours, expiresAt: g.expiresAt } });
    return { id: g.id, expiresAt: g.expiresAt };
  },
};

export const revokeSupportAccessSpec: ActionSpec<{ id: string }, { id: string }> = {
  permission: "support.grants.delete",
  input: z.object({ id: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const res = await tx.supportGrant.updateMany({ where: { id: input.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (res.count !== 1) throw new ActionError("NOT_FOUND", DEFAULT_MESSAGE.NOT_FOUND);
    await recordAudit(tx, ctx, { action: "support.revoke", entity: "support_grant", entityId: input.id });
    return { id: input.id };
  },
};

export const listSupportGrantsSpec: ActionSpec<Record<string, never>, { id: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null; status: SupportGrantStatus; grantedBy: string | null }[]> = {
  permission: "support.grants.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const grants = await tx.supportGrant.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
    const ids = [...new Set(grants.map((g) => g.grantedByUserId))];
    const users = ids.length ? await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    return grants.map((g) => ({
      id: g.id, createdAt: g.createdAt, expiresAt: g.expiresAt, revokedAt: g.revokedAt, status: grantStatus(g),
      grantedBy: users.find((u) => u.id === g.grantedByUserId)?.name ?? null,
    }));
  },
};
