"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { listBranchesSpec, createBranchSpec, updateBranchSpec, archiveBranchSpec } from "./specs";

const _listBranches = defineAction(listBranchesSpec);
export async function listBranchesAction(raw: unknown) {
  const res = await _listBranches(raw);
  return res;
}

const _createBranch = defineAction(createBranchSpec);
export async function createBranchAction(raw: unknown) {
  const res = await _createBranch(raw);
  if (res.ok) revalidatePath("/settings/branches");
  return res;
}

const _updateBranch = defineAction(updateBranchSpec);
export async function updateBranchAction(raw: unknown) {
  const res = await _updateBranch(raw);
  if (res.ok) revalidatePath("/settings/branches");
  return res;
}

const _archiveBranch = defineAction(archiveBranchSpec);
export async function archiveBranchAction(raw: unknown) {
  const res = await _archiveBranch(raw);
  if (res.ok) revalidatePath("/settings/branches");
  return res;
}

