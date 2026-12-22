"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { archiveProductSpec, createProductSpec, restoreProductSpec, updateProductSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) revalidatePath("/products");
  return res;
};

const _create = defineAction(createProductSpec);
export async function createProductAction(raw: unknown) {
  return refresh(await _create(raw));
}

const _update = defineAction(updateProductSpec);
export async function updateProductAction(raw: unknown) {
  return refresh(await _update(raw));
}

const _archive = defineAction(archiveProductSpec);
export async function archiveProductAction(raw: unknown) {
  return refresh(await _archive(raw));
}

const _restore = defineAction(restoreProductSpec);
export async function restoreProductAction(raw: unknown) {
  return refresh(await _restore(raw));
}
