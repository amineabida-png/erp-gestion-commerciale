import { beforeAll, describe, expect, it, vi } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { disableMemberSpec, inviteMemberSpec, updateMemberRoleSpec } from "@/modules/users/members/specs";
import { createRoleSpec, deleteRoleSpec, updateRolePermissionsSpec } from "@/modules/users/roles/specs";
import { acceptInvitation, getInvitation } from "@/modules/users/members/invitations";
import { platformDb } from "@/platform/admin/db";
import { adminContext, memberContext } from "../helpers/context";
import { lastMailTo, firstLink } from "../../e2e/helpers/mail";

const errCode = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);
const roleId = (tenantId: string, key: string) => platformDb.role.findFirstOrThrow({ where: { tenantId, key } }).then((r) => r.id);

async function unlimited(tenantId: string) {
  const plan = await platformDb.plan.upsert({
    where: { code: "TEST_UNLIMITED" }, update: {},
    create: { code: "TEST_UNLIMITED", name: { fr: "U" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: [], priceMonthlyMad: "0" },
  });
  await platformDb.tenant.update({ where: { id: tenantId }, data: { planId: plan.id } });
}

let A: Awaited<ReturnType<typeof adminContext>>;

beforeAll(async () => {
  A = await adminContext();
  await unlimited(A.tenantId);
});

function tokenFromMail(email: string) {
  const link = firstLink(lastMailTo(email)!.text!);
  return decodeURIComponent(link.split("/invitation/")[1]);
}

describe("invitations", () => {
  it("inviter un nouvel utilisateur envoie un lien ; il choisit son mot de passe et devient ACTIVE", async () => {
    const email = `new-${crypto.randomUUID().slice(0, 8)}@test.ma`;
    const res = await runAction(inviteMemberSpec, A.ctx, { email, roleId: await roleId(A.tenantId, "accountant"), branchScope: "ALL" });
    expect(res.ok).toBe(true);
    const token = tokenFromMail(email);
    const info = await getInvitation(token);
    expect(info).toMatchObject({ email, needsPassword: true });
    await acceptInvitation(token, { name: "Nadia Compta", password: "MotDePasse-Compta-1" });
    const m = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, user: { email } } });
    expect(m.status).toBe("ACTIVE");
    expect(await platformDb.account.count({ where: { user: { email }, providerId: "credential" } })).toBe(1);
  });

  it("un jeton réutilisé est refusé", async () => {
    const email = `reuse-${crypto.randomUUID().slice(0, 8)}@test.ma`;
    await runAction(inviteMemberSpec, A.ctx, { email, roleId: await roleId(A.tenantId, "cashier"), branchScope: "ALL" });
    const token = tokenFromMail(email);
    await acceptInvitation(token, { name: "Caissier", password: "MotDePasse-Caisse-1" });
    await expect(acceptInvitation(token, { name: "x", password: "MotDePasse-Caisse-2" })).rejects.toThrow(/invitation/i);
  });

  it("un jeton expiré ou falsifié est refusé", async () => {
    const email = `exp-${crypto.randomUUID().slice(0, 8)}@test.ma`;
    await runAction(inviteMemberSpec, A.ctx, { email, roleId: await roleId(A.tenantId, "cashier"), branchScope: "ALL" });
    const token = tokenFromMail(email);
    expect(await getInvitation(token.slice(0, -2) + "zz")).toBeNull();
    await platformDb.verification.updateMany({ where: { identifier: { startsWith: "invite:" } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await getInvitation(token)).toBeNull();
    await expect(acceptInvitation(token, { name: "x", password: "MotDePasse-Exp-001" })).rejects.toThrow(/invitation/i);
  });

  it("un utilisateur existant d'une autre entreprise accepte et obtient 2 memberships, sans changer son mot de passe", async () => {
    const other = await adminContext();
    const user = await platformDb.user.findUniqueOrThrow({ where: { id: other.userId } });
    const before = await platformDb.account.findFirstOrThrow({ where: { userId: user.id } });
    await runAction(inviteMemberSpec, A.ctx, { email: user.email, roleId: await roleId(A.tenantId, "external_accountant"), branchScope: "ALL" });
    const token = tokenFromMail(user.email);
    expect((await getInvitation(token))?.needsPassword).toBe(false);
    // A password-protected account joins only when its owner is signed in.
    await expect(acceptInvitation(token, {})).rejects.toThrow(/LOGIN_REQUIRED/);
    await acceptInvitation(token, {}, { sessionUserId: user.id });
    expect(await platformDb.membership.count({ where: { userId: user.id, status: "ACTIVE" } })).toBe(2);
    const after = await platformDb.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(after.password).toBe(before.password);
  });

  it("sans email configuré, l'invitation renvoie le lien à transmettre ; avec email, elle ne le renvoie pas", async () => {
    const withMail = await runAction(inviteMemberSpec, A.ctx, { email: `m-${crypto.randomUUID().slice(0, 8)}@test.ma`, roleId: await roleId(A.tenantId, "cashier"), branchScope: "ALL" });
    expect(withMail.ok && withMail.data.inviteUrl).toBeNull();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_URL", "");
    try {
      const email = `nomail-${crypto.randomUUID().slice(0, 8)}@test.ma`;
      const res = await runAction(inviteMemberSpec, A.ctx, { email, roleId: await roleId(A.tenantId, "cashier"), branchScope: "ALL" });
      expect(res.ok).toBe(true);
      const url = res.ok ? res.data.inviteUrl : null;
      expect(url).toMatch(/\/invitation\//);
      expect(lastMailTo(email)).toBeNull();
      expect(await getInvitation(decodeURIComponent(url!.split("/invitation/")[1]))).toMatchObject({ email, needsPassword: true });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("inviter un membre déjà présent → CONFLICT", async () => {
    const me = await platformDb.user.findUniqueOrThrow({ where: { id: A.userId } });
    expect(errCode(await runAction(inviteMemberSpec, A.ctx, { email: me.email, roleId: await roleId(A.tenantId, "cashier"), branchScope: "ALL" }))).toBe("CONFLICT");
  });

  it("limite maxUsers atteinte → LIMIT_REACHED", async () => {
    const s = await adminContext(); // Starter: 3 utilisateurs
    const r = await roleId(s.tenantId, "cashier");
    expect(errCode(await runAction(inviteMemberSpec, s.ctx, { email: `l1-${s.tenantId.slice(0, 6)}@test.ma`, roleId: r, branchScope: "ALL" }))).toBe("OK");
    expect(errCode(await runAction(inviteMemberSpec, s.ctx, { email: `l2-${s.tenantId.slice(0, 6)}@test.ma`, roleId: r, branchScope: "ALL" }))).toBe("OK");
    expect(errCode(await runAction(inviteMemberSpec, s.ctx, { email: `l3-${s.tenantId.slice(0, 6)}@test.ma`, roleId: r, branchScope: "ALL" }))).toBe("LIMIT_REACHED");
  });

  it("un rôle d'une autre entreprise ne peut pas être attribué", async () => {
    const other = await adminContext();
    expect(errCode(await runAction(inviteMemberSpec, A.ctx, { email: `x-${crypto.randomUUID().slice(0, 6)}@test.ma`, roleId: await roleId(other.tenantId, "admin"), branchScope: "ALL" }))).toBe("NOT_FOUND");
  });
});

describe("gestion des membres", () => {
  it("désactiver le dernier admin → CONFLICT", async () => {
    const m = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, userId: A.userId } });
    expect(errCode(await runAction(disableMemberSpec, A.ctx, { membershipId: m.id }))).toBe("CONFLICT");
  });

  it("rétrograder le dernier admin → CONFLICT", async () => {
    const m = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, userId: A.userId } });
    expect(errCode(await runAction(updateMemberRoleSpec, A.ctx, { membershipId: m.id, roleId: await roleId(A.tenantId, "manager"), branchScope: "ALL" }))).toBe("CONFLICT");
  });

  it("un membre ne peut pas attribuer un rôle plus puissant que le sien", async () => {
    const gm = await memberContext(A.tenantId, "general_manager");
    // On donne au DG le droit de gérer les membres, mais pas toutes les permissions de l'admin
    await platformDb.rolePermission.create({ data: { tenantId: A.tenantId, roleId: await roleId(A.tenantId, "general_manager"), permission: "users.members.update" } });
    const ctx = { ...gm.ctx, permissions: new Set([...gm.ctx.permissions, "users.members.update"]) };
    const target = await memberContext(A.tenantId, "basic_user");
    const membership = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, userId: target.userId } });
    expect(errCode(await runAction(updateMemberRoleSpec, ctx, { membershipId: membership.id, roleId: await roleId(A.tenantId, "admin"), branchScope: "ALL" }))).toBe("FORBIDDEN");
  });

  it("un membre désactivé perd l'accès à sa requête suivante", async () => {
    const target = await memberContext(A.tenantId, "basic_user");
    const membership = await platformDb.membership.findFirstOrThrow({ where: { tenantId: A.tenantId, userId: target.userId } });
    expect(errCode(await runAction(disableMemberSpec, A.ctx, { membershipId: membership.id }))).toBe("OK");
    const { resolveContext, NoActiveTenantError } = await import("@/platform/auth/context");
    await expect(resolveContext({ userId: target.userId, activeTenantId: A.tenantId, ip: null, userAgent: null, locale: "fr" })).rejects.toBeInstanceOf(NoActiveTenantError);
  });
});

describe("rôles", () => {
  it("manager sans users.roles.update → FORBIDDEN", async () => {
    const mgr = await memberContext(A.tenantId, "manager");
    expect(errCode(await runAction(updateRolePermissionsSpec, mgr.ctx, { roleId: await roleId(A.tenantId, "cashier"), permissions: [] }))).toBe("FORBIDDEN");
  });

  it("créer un rôle personnalisé, puis le supprimer tant qu'il n'est pas utilisé", async () => {
    const r = await runAction(createRoleSpec, A.ctx, { key: "magasinier", name: { fr: "Magasinier", ar: "أمين المخزن", en: "Storekeeper" }, permissions: ["settings.warehouses.view"] });
    expect(r.ok).toBe(true);
    expect(errCode(await runAction(deleteRoleSpec, A.ctx, { roleId: r.ok ? r.data.id : "" }))).toBe("OK");
  });

  it("une permission inconnue → VALIDATION ; un rôle système ne se supprime pas", async () => {
    expect(errCode(await runAction(createRoleSpec, A.ctx, { key: "pirate", name: { fr: "P", ar: "P", en: "P" }, permissions: ["platform.everything"] }))).toBe("VALIDATION");
    expect(errCode(await runAction(deleteRoleSpec, A.ctx, { roleId: await roleId(A.tenantId, "cashier") }))).toBe("CONFLICT");
  });

  it("les permissions du rôle admin ne sont pas modifiables", async () => {
    expect(errCode(await runAction(updateRolePermissionsSpec, A.ctx, { roleId: await roleId(A.tenantId, "admin"), permissions: [] }))).toBe("CONFLICT");
  });
});
