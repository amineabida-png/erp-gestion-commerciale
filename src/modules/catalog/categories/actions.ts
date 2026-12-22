"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { archiveCategorySpec, createCategorySpec, restoreCategorySpec, updateCategorySpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) {
    revalidatePath("/products/categories");
    revalidatePath("/products");
  }
  return res;
};

const _create = defineAction(createCategorySpec);
export async function createCategoryAction(raw: unknown) {
  return refresh(await _create(raw));
}

const _update = defineAction(updateCategorySpec);
export async function updateCategoryAction(raw: unknown) {
  return refresh(await _update(raw));
}

const _archive = defineAction(archiveCategorySpec);
export async function archiveCategoryAction(raw: unknown) {
  return refresh(await _archive(raw));
}

const _restore = defineAction(restoreCategorySpec);
export async function restoreCategoryAction(raw: unknown) {
  return refresh(await _restore(raw));
}
