import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { runAction } from "@/platform/actions/define-action";
import { disableMemberSpec, inviteMemberSpec, listMembersSpec, updateMemberRoleSpec } from "@/modules/users/members/specs";
import { createRoleSpec } from "@/modules/users/roles/specs";
import { getInvitation } from "@/modules/users/members/invitations";
import { createTenantWithOwner } from "@/platform/tenancy/signup";
import { resolveContext } from "@/platform/auth/context";
import { platformDb } from "@/platform/admin/db";
import { adminContext } from "../helpers/context";
import { signupInput } from "../helpers/fixtures";
import { firstLink, lastMailTo } from "../../e2e/helpers/mail";

const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);
const roleId = (tenantId: string, key: string) => platformDb.role.findFirstOrThrow({ where: { tenantId, key } }).then((r) => r.id);
const mail = () => `h-${randomUUID().slice(0, 8)}@test.ma`;
const tokenFromMail = (email: string) => decodeURIComponent(firstLink(lastMailTo(email)!.text!).split("/invitation/")[1]);

async function unlimited(tenantId: string) {
  const plan = await platformDb.plan.upsert({
    where: { code: "TEST_UNLIMITED" }, update: {},
    create: { code: "TEST_UNLIMITED", name: { fr: "U" }, limits: { maxUsers: null, maxBranches: null, maxWarehouses: null }, modules: [], priceMonthlyMad: "0" },
  });
  await platformDb.tenant.update({ where: { id: tenantId }, data: { planId: plan.id } });
}

/** Adds an ACTIVE member with the given role and branch scope, returns membership id and context. */
async function addMember(tenantId: string, rId: string, branchIds: string[] | "ALL") {
  const user = await platformDb.user.create({ data: { name: "Membre", email: mail() } });
  const m = await platformDb.membership.create({
    data: {
      tenantId, userId: user.id, roleId: rId, branchScope: branchIds === "ALL" ? "ALL" : "LIST",
      branches: branchIds === "ALL" ? undefined : { create: branchIds.map((branchId) => ({ tenantId, branchId })) },
    },
  });
  const ctx = await resolveContext({ userId: user.id, activeTenantId: tenantId, ip: null, userAgent: null, locale: "fr" });
  return { membershipId: m.id, ctx };
}

let A: Awaited<ReturnType<typeof adminContext>>;
let rhRole: string;
let cas: string;
let rbt: string;

beforeAll(async () => {
  A = await adminContext();
  await unlimited(A.tenantId);
  cas = (await platformDb.branch.create({ data: { tenantId: A.tenantId, code: "CAS", name: "Casa" } })).id;
  rbt = (await platformDb.branch.create({ data: { tenantId: A.tenantId, code: "RBT", name: "Rabat" } })).id;
  const r = await runAction(createRoleSpec, A.ctx, {
    key: "ressources_humaines", name: { fr: "Ressources humaines", ar: "الموارد البشرية", en: "Human resources" },
    permissions: ["settings.company.view", "settings.branches.view", "catalog.products.view", "users.members.view", "users.members.create", "users.members.update", "users.members.delete", "users.roles.view"],
  });
  if (!r.ok) throw new Error(r.error.code);
  rhRole = r.data.id;
});

describe("gestion des membres : hiérarchie et portée", () => {
  it("un membre moins privilégié ne peut ni désactiver ni rétrograder un administrateur", async () => {
    const admin2 = await addMember(A.tenantId, await roleId(A.tenantId, "admin"), "ALL");
    const rh = await addMember(A.tenantId, rhRole, "ALL");
    expect(code(await runAction(disableMemberSpec, rh.ctx, { membershipId: admin2.membershipId }))).toBe("FORBIDDEN");
    expect(code(await runAction(updateMemberRoleSpec, rh.ctx, { membershipId: admin2.membershipId, roleId: rhRole, branchScope: "ALL" }))).toBe("FORBIDDEN");
    const still = await platformDb.membership.findUniqueOrThrow({ where: { id: admin2.membershipId }, include: { role: true } });
    expect(still.status).toBe("ACTIVE");
    expect(still.role.key).toBe("admin");
  });

  it("un membre non administrateur ne peut pas modifier sa propre adhésion (ni élargir sa portée)", async () => {
    const rh = await addMember(A.tenantId, rhRole, [cas]);
    expect(code(await runAction(updateMemberRoleSpec, rh.ctx, { membershipId: rh.membershipId, roleId: rhRole, branchScope: "ALL" }))).toBe("FORBIDDEN");
    expect(code(await runAction(disableMemberSpec, rh.ctx, { membershipId: rh.membershipId }))).toBe("FORBIDDEN");
  });

  it("un membre limité à une agence ne peut pas inviter ou affecter hors de sa portée", async () => {
    const rh = await addMember(A.tenantId, rhRole, [cas]);
    const basic = await roleId(A.tenantId, "basic_user");
    expect(code(await runAction(inviteMemberSpec, rh.ctx, { email: mail(), roleId: basic, branchScope: "ALL" }))).toBe("FORBIDDEN");
    expect(code(await runAction(inviteMemberSpec, rh.ctx, { email: mail(), roleId: basic, branchScope: "LIST", branchIds: [rbt] }))).toBe("FORBIDDEN");
    expect(code(await runAction(inviteMemberSpec, rh.ctx, { email: mail(), roleId: basic, branchScope: "LIST", branchIds: [cas] }))).toBe("OK");
  });

  it("deux administrateurs qui se désactivent mutuellement en même temps laissent au moins un administrateur", async () => {
    const T = await adminContext();
    const other = await addMember(T.tenantId, await roleId(T.tenantId, "admin"), "ALL");
    const ownerMembership = await platformDb.membership.findFirstOrThrow({ where: { tenantId: T.tenantId, userId: T.userId } });
    await Promise.all([
      runAction(disableMemberSpec, T.ctx, { membershipId: other.membershipId }),
      runAction(disableMemberSpec, other.ctx, { membershipId: ownerMembership.id }),
    ]);
    const admins = await platformDb.membership.count({ where: { tenantId: T.tenantId, status: "ACTIVE", role: { key: "admin" } } });
    expect(admins).toBeGreaterThanOrEqual(1);
  });
});

describe("invitations : confidentialité et cycle de vie", () => {
  it("inviter l'utilisateur d'une autre entreprise ne révèle pas son nom", async () => {
    const other = signupInput({ ownerName: "Nom Secret Concurrent" });
    await createTenantWithOwner(other);
    const r = await runAction(inviteMemberSpec, A.ctx, { email: other.email, roleId: await roleId(A.tenantId, "basic_user"), branchScope: "ALL" });
    expect(r.ok).toBe(true);
    const list = await runAction(listMembersSpec, A.ctx, {});
    expect(list.ok).toBe(true);
    if (list.ok) {
      const row = list.data.find((m) => m.email === other.email)!;
      expect(row.status).toBe("INVITED");
      expect(row.name).toBeNull();
      expect(JSON.stringify(list.data)).not.toContain("Nom Secret Concurrent");
    }
  });

  it("un membre désactivé peut être réinvité, et une invitation peut être renvoyée (l'ancien lien ne marche plus)", async () => {
    const email = mail();
    const basic = await roleId(A.tenantId, "basic_user");
    const first = await runAction(inviteMemberSpec, A.ctx, { email, roleId: basic, branchScope: "ALL" });
    expect(first.ok).toBe(true);
    const oldToken = tokenFromMail(email);

    const resent = await runAction(inviteMemberSpec, A.ctx, { email, roleId: basic, branchScope: "ALL" });
    expect(code(resent)).toBe("OK");
    const newToken = tokenFromMail(email);
    expect(newToken).not.toBe(oldToken);
    expect(await getInvitation(oldToken)).toBeNull();
    expect(await getInvitation(newToken)).not.toBeNull();

    if (!first.ok) return;
    expect((await runAction(disableMemberSpec, A.ctx, { membershipId: first.data.membershipId })).ok).toBe(true);
    const again = await runAction(inviteMemberSpec, A.ctx, { email, roleId: basic, branchScope: "ALL" });
    expect(code(again)).toBe("OK");
    const m = await platformDb.membership.findUniqueOrThrow({ where: { id: first.data.membershipId } });
    expect(m.status).toBe("INVITED");
  });

  it("une personne déjà membre ACTIVE ne peut pas être réinvitée", async () => {
    const owner = await platformDb.user.findUniqueOrThrow({ where: { id: A.userId } });
    const r = await runAction(inviteMemberSpec, A.ctx, { email: owner.email, roleId: await roleId(A.tenantId, "basic_user"), branchScope: "ALL" });
    expect(code(r)).toBe("CONFLICT");
  });

  it("une invitation reçue n'empêche pas la personne de créer sa propre entreprise", async () => {
    const email = mail();
    expect((await runAction(inviteMemberSpec, A.ctx, { email, roleId: await roleId(A.tenantId, "basic_user"), branchScope: "ALL" })).ok).toBe(true);
    const invited = await platformDb.user.findUniqueOrThrow({ where: { email } });
    const created = await createTenantWithOwner(signupInput({ email, ownerName: "Vraie Personne" }));
    expect(created.userId).toBe(invited.id);
    const account = await platformDb.account.findFirst({ where: { userId: invited.id, providerId: "credential" } });
    expect(account).not.toBeNull();
  });
});
