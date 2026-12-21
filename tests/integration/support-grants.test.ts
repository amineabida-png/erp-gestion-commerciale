import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { platformDb } from "@/platform/admin/db";
import { startSupportSession, endSupportSession } from "@/platform/admin/support";
import { grantSupportAccessSpec, revokeSupportAccessSpec, listSupportGrantsSpec } from "@/platform/support/grants";
import { resolveContext, NoActiveTenantError } from "@/platform/auth/context";
import { runAction } from "@/platform/actions/define-action";
import { listBranchesSpec, createBranchSpec } from "@/modules/settings/branches/specs";
import { listAuditSpec } from "@/modules/audit/specs";
import { createUserFixture } from "../helpers/fixtures";
import { recordSupportPageView, recordSupportSessionEnd } from "@/platform/support/audit";
import { adminContext, memberContext } from "../helpers/context";

async function supportAgent() {
  const user = await createUserFixture();
  await platformDb.platformAdmin.create({ data: { userId: user.id } });
  const session = await platformDb.session.create({
    data: { userId: user.id, token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) },
  });
  return { userId: user.id, sessionId: session.id };
}

const supportCtx = (agent: { userId: string }, tenantId: string, supportGrantId: string | null) =>
  resolveContext({ userId: agent.userId, activeTenantId: tenantId, supportGrantId, ip: "10.9.9.9", userAgent: "support", locale: "fr" });

async function grantFor(ctx: Awaited<ReturnType<typeof adminContext>>["ctx"], hours?: number) {
  const res = await runAction(grantSupportAccessSpec, ctx, hours === undefined ? {} : { hours });
  if (!res.ok) throw new Error(res.error.code);
  return res.data;
}

describe("accès support", () => {
  it("le client accorde un accès de 24 h par défaut, borné de 1 à 72 h, réservé aux droits support.grants.create", async () => {
    const { tenantId, ctx } = await adminContext();
    const g = await grantFor(ctx);
    const hours = (g.expiresAt.getTime() - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);

    const tooLong = await runAction(grantSupportAccessSpec, ctx, { hours: 73 });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error.code).toBe("VALIDATION");

    const { ctx: basic } = await memberContext(tenantId, "basic_user");
    const denied = await runAction(grantSupportAccessSpec, basic, {});
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe("FORBIDDEN");
  });

  it("startSupportSession sans autorisation active → FORBIDDEN", async () => {
    const { tenantId } = await adminContext();
    const agent = await supportAgent();
    const res = await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("FORBIDDEN");
  });

  it("un utilisateur qui n'est pas Super Admin ne peut pas ouvrir de session support", async () => {
    const { tenantId, ctx } = await adminContext();
    await grantFor(ctx);
    const user = await createUserFixture();
    const session = await platformDb.session.create({ data: { userId: user.id, token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } });
    const res = await startSupportSession({ adminUserId: user.id, sessionId: session.id, tenantId, ip: null, userAgent: null });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("FORBIDDEN");
  });

  it("avec autorisation : session en lecture seule, chaque accès audité support:true et visible par l'admin du tenant", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    const grant = await grantFor(admin);
    const agent = await supportAgent();
    const started = await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: "10.9.9.9", userAgent: "support" });
    expect(started.ok).toBe(true);
    const session = await platformDb.session.findUniqueOrThrow({ where: { id: agent.sessionId } });
    expect(session.activeTenantId).toBe(tenantId);
    expect(session.supportGrantId).toBe(grant.id);

    const ctx = await supportCtx(agent, tenantId, grant.id);
    expect(ctx.isSupportSession).toBe(true);
    expect([...ctx.permissions].every((p) => p.endsWith(".view"))).toBe(true);

    expect((await runAction(listBranchesSpec, ctx, {})).ok).toBe(true);
    const write = await runAction(createBranchSpec, ctx, { code: "SUP", name: "Interdit" });
    expect(write.ok).toBe(false);
    if (!write.ok) expect(write.error.code).toBe("FORBIDDEN");

    const audit = await runAction(listAuditSpec, admin, { page: 1 });
    expect(audit.ok).toBe(true);
    if (audit.ok) {
      const supportRows = audit.data.rows.filter((r) => r.support);
      expect(supportRows.map((r) => r.action)).toEqual(expect.arrayContaining(["support.session_start", "support.read"]));
      expect(supportRows.every((r) => r.userEmail !== null)).toBe(true);
    }

    const grants = await runAction(listSupportGrantsSpec, admin, {});
    expect(grants.ok && grants.data.find((g) => g.id === grant.id)?.status).toBe("ACTIVE");

    await endSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId });
    const ended = await platformDb.session.findUniqueOrThrow({ where: { id: agent.sessionId } });
    expect(ended.supportGrantId).toBeNull();
    expect(ended.activeTenantId).toBeNull();
  });

  it("une autorisation expirée est refusée à la requête suivante", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    const grant = await grantFor(admin);
    const agent = await supportAgent();
    expect((await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null })).ok).toBe(true);
    await expect(supportCtx(agent, tenantId, grant.id)).resolves.toBeDefined();
    await platformDb.supportGrant.update({ where: { id: grant.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(supportCtx(agent, tenantId, grant.id)).rejects.toBeInstanceOf(NoActiveTenantError);
  });

  it("une autorisation révoquée pendant la session est refusée immédiatement", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    const grant = await grantFor(admin);
    const agent = await supportAgent();
    expect((await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null })).ok).toBe(true);
    await expect(supportCtx(agent, tenantId, grant.id)).resolves.toBeDefined();
    const revoked = await runAction(revokeSupportAccessSpec, admin, { id: grant.id });
    expect(revoked.ok).toBe(true);
    await expect(supportCtx(agent, tenantId, grant.id)).rejects.toBeInstanceOf(NoActiveTenantError);
    const again = await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null });
    expect(again.ok).toBe(false);
  });

  it("l'autorisation d'un tenant n'ouvre pas un autre tenant", async () => {
    const a = await adminContext();
    const b = await adminContext();
    const grantA = await grantFor(a.ctx);
    const agent = await supportAgent();
    await expect(supportCtx(agent, b.tenantId, grantA.id)).rejects.toBeInstanceOf(NoActiveTenantError);
    const res = await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId: b.tenantId, ip: null, userAgent: null });
    expect(res.ok).toBe(false);
  });

  it("un Super Admin ne peut pas réutiliser une autorisation sans être Super Admin (retrait du rôle)", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    const grant = await grantFor(admin);
    const agent = await supportAgent();
    expect((await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null })).ok).toBe(true);
    await platformDb.platformAdmin.delete({ where: { userId: agent.userId } });
    await expect(supportCtx(agent, tenantId, grant.id)).rejects.toBeInstanceOf(NoActiveTenantError);
  });
});

describe("accès support : traçabilité complète", () => {
  const auditActions = async (tenantId: string) =>
    (await platformDb.auditLog.findMany({ where: { tenantId, support: true }, orderBy: { at: "asc" } })).map((a) => a.action);

  it("une écriture refusée pendant la session support est tracée (support.denied)", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    const grant = await grantFor(admin);
    const agent = await supportAgent();
    await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null });
    const ctx = await supportCtx(agent, tenantId, grant.id);
    expect((await runAction(createBranchSpec, ctx, { code: "SUP", name: "Interdit" })).ok).toBe(false);
    expect(await auditActions(tenantId)).toContain("support.denied");
  });

  it("une consultation de page en session support est tracée", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    const grant = await grantFor(admin);
    const agent = await supportAgent();
    await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null });
    const ctx = await supportCtx(agent, tenantId, grant.id);
    await recordSupportPageView(ctx, "/");
    const rows = await platformDb.auditLog.findMany({ where: { tenantId, action: "support.read", entity: "page" } });
    expect(rows.map((r) => r.entityId)).toContain("/");
  });

  it("révocation : la session de l'agent est fermée et la fin est tracée avec le motif", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    const grant = await grantFor(admin);
    const agent = await supportAgent();
    await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null });
    await runAction(revokeSupportAccessSpec, admin, { id: grant.id });
    await expect(resolveContext({ userId: agent.userId, sessionId: agent.sessionId, activeTenantId: tenantId, supportGrantId: grant.id, ip: null, userAgent: null, locale: "fr" }))
      .rejects.toBeInstanceOf(NoActiveTenantError);
    const session = await platformDb.session.findUniqueOrThrow({ where: { id: agent.sessionId } });
    expect(session.supportGrantId).toBeNull();
    expect(session.activeTenantId).toBeNull();
    const end = await platformDb.auditLog.findFirst({ where: { tenantId, action: "support.session_end" } });
    expect(end?.after).toMatchObject({ reason: "revoked" });
  });

  it("ouvrir une session sur B pendant une session sur A trace la fin de la session A", async () => {
    const a = await adminContext();
    const b = await adminContext();
    await grantFor(a.ctx);
    await grantFor(b.ctx);
    const agent = await supportAgent();
    await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId: a.tenantId, ip: null, userAgent: null });
    await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId: b.tenantId, ip: null, userAgent: null });
    expect(await auditActions(a.tenantId)).toContain("support.session_end");
  });

  it("la déconnexion pendant une session support trace la fin", async () => {
    const { tenantId, ctx: admin } = await adminContext();
    await grantFor(admin);
    const agent = await supportAgent();
    await startSupportSession({ adminUserId: agent.userId, sessionId: agent.sessionId, tenantId, ip: null, userAgent: null });
    const session = await platformDb.session.findUniqueOrThrow({ where: { id: agent.sessionId } });
    await recordSupportSessionEnd({ ...session, reason: "logout" });
    const end = await platformDb.auditLog.findFirst({ where: { tenantId, action: "support.session_end" } });
    expect(end?.after).toMatchObject({ reason: "logout" });
  });
});
