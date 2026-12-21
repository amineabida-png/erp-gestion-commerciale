import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isPermission } from "@/platform/permissions/catalog";
import { isUniqueViolation } from "@/platform/db/errors";
import { assertCanGrant, loadOwnRole } from "../shared";

const permissionList = z.array(z.string().refine(isPermission, { message: "errors.unknownPermission" })).max(500);
const nameSchema = z.object({
  fr: z.string().trim().min(2).max(60),
  ar: z.string().trim().min(2).max(60),
  en: z.string().trim().min(2).max(60),
});
const createInput = z.object({
  key: z.string().trim().toLowerCase().pipe(z.string().regex(/^[a-z][a-z0-9_]{2,30}$/, { message: "errors.code_format" })),
  name: nameSchema,
  permissions: permissionList,
});

export const listRolesSpec: ActionSpec<Record<string, never>, { id: string; key: string; name: unknown; system: boolean; permissions: string[]; members: number }[]> = {
  permission: "users.roles.view",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const roles = await tx.role.findMany({ include: { permissions: true, _count: { select: { memberships: true } } }, orderBy: [{ system: "desc" }, { key: "asc" }] });
    return roles.map((r) => ({ id: r.id, key: r.key, name: r.name, system: r.system, permissions: r.permissions.map((p) => p.permission), members: r._count.memberships }));
  },
};

export const createRoleSpec: ActionSpec<z.output<typeof createInput>, { id: string }> = {
  permission: "users.roles.create",
  input: createInput as unknown as z.ZodType<z.output<typeof createInput>>,
  handler: async ({ ctx, input, tx }) => {
    assertCanGrant(ctx, input.permissions);
    try {
      const role = await tx.role.create({
        data: {
          tenantId: ctx.tenantId, key: input.key, name: input.name, system: false,
          permissions: { create: [...new Set(input.permissions)].map((permission) => ({ tenantId: ctx.tenantId, permission })) },
        },
      });
      await recordAudit(tx, ctx, { action: "role.create", entity: "role", entityId: role.id, after: { key: input.key, permissions: input.permissions } });
      return { id: role.id };
    } catch (e) {
      if (isUniqueViolation(e)) throw new ActionError("CONFLICT", "errors.code_taken", { key: ["errors.code_taken"] });
      throw e;
    }
  },
};

export const updateRolePermissionsSpec: ActionSpec<{ roleId: string; permissions: string[] }, { id: string }> = {
  permission: "users.roles.update",
  input: z.object({ roleId: z.uuid(), permissions: permissionList }),
  handler: async ({ ctx, input, tx }) => {
    const role = await loadOwnRole(tx, input.roleId);
    if (role.key === "admin") throw new ActionError("CONFLICT", "errors.adminRoleLocked");
    const before = role.permissions.map((p) => p.permission);
    // Granting or removing a permission both require holding it.
    assertCanGrant(ctx, [...input.permissions, ...before.filter((p) => !input.permissions.includes(p))]);
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
    await tx.rolePermission.createMany({ data: [...new Set(input.permissions)].map((permission) => ({ tenantId: ctx.tenantId, roleId: role.id, permission })) });
    await recordAudit(tx, ctx, { action: "role.update", entity: "role", entityId: role.id, before: { permissions: before }, after: { permissions: input.permissions } });
    return { id: role.id };
  },
};

export const deleteRoleSpec: ActionSpec<{ roleId: string }, { id: string }> = {
  permission: "users.roles.delete",
  input: z.object({ roleId: z.uuid() }),
  handler: async ({ ctx, input, tx }) => {
    const role = await loadOwnRole(tx, input.roleId);
    if (role.system) throw new ActionError("CONFLICT", "errors.systemRole");
    if ((await tx.membership.count({ where: { roleId: role.id } })) > 0) throw new ActionError("CONFLICT", "errors.roleInUse");
    await tx.role.delete({ where: { id: role.id } });
    await recordAudit(tx, ctx, { action: "role.delete", entity: "role", entityId: role.id, before: { key: role.key } });
    return { id: role.id };
  },
};
