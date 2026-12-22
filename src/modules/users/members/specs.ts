import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { assertWithinLimit } from "@/platform/tenancy/limits";
import { assertCanGrant, assertCanManage, assertOwnBranches, assertWithinOwnScope, loadOwnRole, lockAdminMemberships, otherActiveAdmins } from "../shared";
import { issueInvitation } from "./invitations";

const scope = {
  branchScope: z.enum(["ALL", "LIST"]),
  branchIds: z.array(z.uuid()).max(200).default([]),
};
const inviteInput = z
  .object({ email: z.string().trim().toLowerCase().pipe(z.email({ message: "errors.email" })), roleId: z.uuid(), ...scope })
  .refine((v) => v.branchScope === "ALL" || v.branchIds.length > 0, { path: ["branchIds"], message: "errors.branchRequired" });
const updateInput = z
  .object({ membershipId: z.uuid(), roleId: z.uuid(), ...scope })
  .refine((v) => v.branchScope === "ALL" || v.branchIds.length > 0, { path: ["branchIds"], message: "errors.branchRequired" });

export type MemberRow = {
  membershipId: string; userId: string; name: string | null; email: string; status: string;
  roleId: string; roleKey: string; roleName: unknown; branchScope: "ALL" | "LIST"; branchIds: string[];
};

export const listMembersSpec: ActionSpec<Record<string, never>, MemberRow[]> = {
  permission: "users.members.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) => {
    const rows = await tx.membership.findMany({
      where: { tenantId: ctx.tenantId },
      include: { user: { select: { name: true, email: true } }, role: { select: { key: true, name: true } }, branches: true },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((m) => ({
      // Until they accept, the name comes from another context (possibly another company): never expose it.
      membershipId: m.id, userId: m.userId, name: m.status === "INVITED" ? null : m.user.name, email: m.user.email, status: m.status,
      roleId: m.roleId, roleKey: m.role.key, roleName: m.role.name, branchScope: m.branchScope, branchIds: m.branches.map((b) => b.branchId),
    }));
  },
};

export const inviteMemberSpec: ActionSpec<z.output<typeof inviteInput>, { membershipId: string; inviteUrl: string | null }> = {
  permission: "users.members.create",
  input: inviteInput as unknown as z.ZodType<z.output<typeof inviteInput>>,
  handler: async ({ ctx, input, tx }) => {
    const role = await loadOwnRole(tx, input.roleId);
    assertCanGrant(ctx, role.permissions.map((p) => p.permission));
    assertWithinOwnScope(ctx, input.branchScope, input.branchIds);
    await assertOwnBranches(tx, input.branchScope === "LIST" ? input.branchIds : []);

    let user = await tx.user.findUnique({ where: { email: input.email } });
    const existing = user ? await tx.membership.findFirst({ where: { tenantId: ctx.tenantId, userId: user.id } }) : null;
    if (existing?.status === "ACTIVE") {
      throw new ActionError("CONFLICT", "errors.alreadyMember", { email: ["errors.alreadyMember"] });
    }
    // A DISABLED member comes back (counts again in the plan); an INVITED one gets a fresh link (resend).
    if (!existing || existing.status === "DISABLED") await assertWithinLimit(tx, ctx.tenantId, "maxUsers");
    user ??= await tx.user.create({ data: { name: input.email, email: input.email } });

    const branches = input.branchScope === "LIST" ? { create: input.branchIds.map((branchId) => ({ tenantId: ctx.tenantId, branchId })) } : undefined;
    let m;
    if (existing) {
      await tx.membershipBranch.deleteMany({ where: { membershipId: existing.id } });
      m = await tx.membership.update({ where: { id: existing.id }, data: { roleId: role.id, status: "INVITED", branchScope: input.branchScope, branches } });
    } else {
      m = await tx.membership.create({
        data: { tenantId: ctx.tenantId, userId: user.id, roleId: role.id, status: "INVITED", branchScope: input.branchScope, branches },
      });
    }
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { name: true } });
    const invitation = await issueInvitation(tx, { tenantId: ctx.tenantId, membershipId: m.id, email: input.email, companyName: tenant.name });
    await recordAudit(tx, ctx, { action: "member.invite", entity: "membership", entityId: m.id, after: { email: input.email, roleKey: role.key, branchScope: input.branchScope } });
    return { membershipId: m.id, inviteUrl: invitation.emailed ? null : invitation.url };
  },
};

export const updateMemberRoleSpec: ActionSpec<z.output<typeof updateInput>, { membershipId: string }> = {
  permission: "users.members.update",
  input: updateInput as unknown as z.ZodType<z.output<typeof updateInput>>,
  handler: async ({ ctx, input, tx }) => {
    await lockAdminMemberships(tx, ctx.tenantId);
    const before = await tx.membership.findFirst({ where: { id: input.membershipId, tenantId: ctx.tenantId }, include: { role: { include: { permissions: true } }, branches: true } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    assertCanManage(ctx, { userId: before.userId, permissions: before.role.permissions.map((p) => p.permission) });
    const role = await loadOwnRole(tx, input.roleId);
    assertCanGrant(ctx, role.permissions.map((p) => p.permission));
    assertWithinOwnScope(ctx, input.branchScope, input.branchIds);
    if (before.role.key === "admin" && role.key !== "admin" && (await otherActiveAdmins(tx, ctx.tenantId, before.id)) === 0) {
      throw new ActionError("CONFLICT", "errors.lastAdmin");
    }
    await assertOwnBranches(tx, input.branchScope === "LIST" ? input.branchIds : []);
    await tx.membershipBranch.deleteMany({ where: { membershipId: before.id } });
    await tx.membership.update({
      where: { id: before.id },
      data: {
        roleId: role.id, branchScope: input.branchScope,
        branches: input.branchScope === "LIST" ? { create: input.branchIds.map((branchId) => ({ tenantId: ctx.tenantId, branchId })) } : undefined,
      },
    });
    await recordAudit(tx, ctx, {
      action: "member.update", entity: "membership", entityId: before.id,
      before: { roleKey: before.role.key, branchScope: before.branchScope, branchIds: before.branches.map((b) => b.branchId) },
      after: { roleKey: role.key, branchScope: input.branchScope, branchIds: input.branchIds },
    });
    return { membershipId: before.id };
  },
};

export const disableMemberSpec: ActionSpec<{ membershipId: string }, { membershipId: string }> = {
  permission: "users.members.delete",
  input: z.object({ membershipId: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    await lockAdminMemberships(tx, ctx.tenantId);
    const m = await tx.membership.findFirst({ where: { id: input.membershipId, tenantId: ctx.tenantId }, include: { role: { include: { permissions: true } } } });
    if (!m) throw new ActionError("NOT_FOUND", "errors.notFound");
    assertCanManage(ctx, { userId: m.userId, permissions: m.role.permissions.map((p) => p.permission) });
    if (m.role.key === "admin" && m.status === "ACTIVE" && (await otherActiveAdmins(tx, ctx.tenantId, m.id)) === 0) {
      throw new ActionError("CONFLICT", "errors.lastAdmin");
    }
    await tx.membership.update({ where: { id: m.id }, data: { status: "DISABLED" } });
    await tx.verification.deleteMany({ where: { identifier: `invite:${m.id}` } });
    await recordAudit(tx, ctx, { action: "member.disable", entity: "membership", entityId: m.id, before: { status: m.status }, after: { status: "DISABLED" } });
    return { membershipId: m.id };
  },
};
