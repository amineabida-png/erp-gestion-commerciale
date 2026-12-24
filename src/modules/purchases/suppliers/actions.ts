"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { createSupplierSpec, decideSupplierTermSpec, setSupplierActiveSpec, updateSupplierSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) revalidatePath("/purchases/suppliers", "layout");
  return res;
};
const _create = defineAction(createSupplierSpec);
const _update = defineAction(updateSupplierSpec);
const _active = defineAction(setSupplierActiveSpec);

export async function createSupplierAction(raw: unknown) { return refresh(await _create(raw)); }
export async function updateSupplierAction(raw: unknown) { return refresh(await _update(raw)); }
export async function setSupplierActiveAction(raw: unknown) { return refresh(await _active(raw)); }
const _decide = defineAction(decideSupplierTermSpec);
export async function decideSupplierTermAction(raw: unknown) { return refresh(await _decide(raw)); }
