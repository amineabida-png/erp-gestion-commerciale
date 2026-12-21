import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { runAction, type ActionSpec } from "@/platform/actions/define-action";
import { recordAudit } from "@/platform/audit/audit";
import { platformDb } from "@/platform/admin/db";
import { adminContext, memberContext } from "../helpers/context";

let admin: Awaited<ReturnType<typeof adminContext>>;

const renameBranch: ActionSpec<{ code: string; name: string }, { id: string }> = {
  permission: "settings.branches.create",
  input: z.object({ code: z.string().min(2), name: z.string().min(2) }),
  handler: async ({ ctx, input, tx }) => {
    const b = await tx.branch.create({ data: { tenantId: ctx.tenantId, code: input.code, name: input.name } });
    await recordAudit(tx, ctx, { action: "branch.create", entity: "branch", entityId: b.id, after: b });
    return { id: b.id };
  },
};

beforeAll(async () => {
  admin = await adminContext();
});

describe("runAction", () => {
  it("permission absente → FORBIDDEN et aucune écriture", async () => {
    const basic = await memberContext(admin.tenantId, "basic_user");
    const res = await runAction(renameBranch, basic.ctx, { code: "FORB", name: "Interdite" });
    expect(res).toEqual({ ok: false, error: { code: "FORBIDDEN", messageKey: "errors.forbidden" } });
    expect(await platformDb.branch.count({ where: { tenantId: admin.tenantId, code: "FORB" } })).toBe(0);
  });

  it("entrée invalide → VALIDATION avec fieldErrors", async () => {
    const res = await runAction(renameBranch, admin.ctx, { code: "X", name: "" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("VALIDATION");
      expect(Object.keys(res.error.fieldErrors ?? {}).sort()).toEqual(["code", "name"]);
    }
  });

  it("handler qui lève une exception → rollback complet, audit compris", async () => {
    const failing: ActionSpec<{ code: string; name: string }, never> = {
      ...renameBranch,
      handler: async (args) => {
        await renameBranch.handler(args);
        throw new Error("boom");
      },
    } as ActionSpec<{ code: string; name: string }, never>;
    const res = await runAction(failing, admin.ctx, { code: "RBK", name: "Rollback" });
    expect(res).toEqual({ ok: false, error: { code: "INTERNAL", messageKey: "errors.generic" } });
    expect(await platformDb.branch.count({ where: { tenantId: admin.tenantId, code: "RBK" } })).toBe(0);
    expect(await platformDb.auditLog.count({ where: { tenantId: admin.tenantId, action: "branch.create", after: { path: ["code"], equals: "RBK" } } })).toBe(0);
  });

  it("succès → une ligne d'audit avec after, ip et userId", async () => {
    const res = await runAction(renameBranch, admin.ctx, { code: "AUD", name: "Auditée" });
    expect(res.ok).toBe(true);
    const log = await platformDb.auditLog.findFirstOrThrow({ where: { tenantId: admin.tenantId, action: "branch.create", entityId: res.ok ? res.data.id : "" } });
    expect(log.userId).toBe(admin.userId);
    expect(log.ip).toBe("10.0.0.1");
    expect((log.after as { code: string }).code).toBe("AUD");
  });

  it("tenant READ_ONLY → READ_ONLY sur une écriture, succès en lecture", async () => {
    const ro = await adminContext();
    await platformDb.tenant.update({ where: { id: ro.tenantId }, data: { status: "READ_ONLY" } });
    const ctx = { ...ro.ctx, tenantStatus: "READ_ONLY" as const };
    const write = await runAction(renameBranch, ctx, { code: "RO", name: "Lecture seule" });
    expect(write).toEqual({ ok: false, error: { code: "READ_ONLY", messageKey: "errors.readOnly" } });
    const read = await runAction(
      { permission: "settings.branches.view", input: z.object({}), handler: async ({ tx }) => tx.branch.count() },
      ctx, {},
    );
    expect(read).toEqual({ ok: true, data: 0 });
  });

  it("module désactivé → MODULE_DISABLED", async () => {
    const res = await runAction({ ...renameBranch, module: "accounting" }, admin.ctx, { code: "MOD", name: "Module" });
    expect(res).toEqual({ ok: false, error: { code: "MODULE_DISABLED", messageKey: "errors.moduleDisabled" } });
  });

  it("une ActionError métier est renvoyée telle quelle", async () => {
    const { ActionError } = await import("@/platform/actions/errors");
    const res = await runAction(
      { permission: "settings.branches.view", input: z.object({}), handler: async () => { throw new ActionError("CONFLICT", "errors.conflict"); } },
      admin.ctx, {},
    );
    expect(res).toEqual({ ok: false, error: { code: "CONFLICT", messageKey: "errors.conflict" } });
  });
});
