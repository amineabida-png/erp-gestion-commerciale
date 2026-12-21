"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { createRoleSpec, deleteRoleSpec, listRolesSpec, updateRolePermissionsSpec } from "./specs";

const _list = defineAction(listRolesSpec);
const _create = defineAction(createRoleSpec);
const _update = defineAction(updateRolePermissionsSpec);
const _delete = defineAction(deleteRoleSpec);

export async function listRolesAction() {
  return _list({});
}
export async function createRoleAction(raw: unknown) {
  const res = await _create(raw);
  if (res.ok) revalidatePath("/settings/roles");
  return res;
}
export async function updateRolePermissionsAction(raw: unknown) {
  const res = await _update(raw);
  if (res.ok) revalidatePath("/settings/roles");
  return res;
}
export async function deleteRoleAction(raw: unknown) {
  const res = await _delete(raw);
  if (res.ok) revalidatePath("/settings/roles");
  return res;
}
