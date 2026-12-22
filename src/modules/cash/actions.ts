"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { addMovementSpec, closeSessionSpec, createRegisterSpec, openSessionSpec, updateRegisterSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) revalidatePath("/cash", "layout");
  return res;
};
const specs = { createRegister: defineAction(createRegisterSpec), updateRegister: defineAction(updateRegisterSpec), openSession: defineAction(openSessionSpec), addMovement: defineAction(addMovementSpec), closeSession: defineAction(closeSessionSpec) };

export async function createRegisterAction(raw: unknown) { return refresh(await specs.createRegister(raw)); }
export async function updateRegisterAction(raw: unknown) { return refresh(await specs.updateRegister(raw)); }
export async function openSessionAction(raw: unknown) { return refresh(await specs.openSession(raw)); }
export async function addMovementAction(raw: unknown) { return refresh(await specs.addMovement(raw)); }
export async function closeSessionAction(raw: unknown) { return refresh(await specs.closeSession(raw)); }
