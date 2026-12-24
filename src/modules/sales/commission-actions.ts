"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { deleteCommissionRuleSpec, markCommissionPaidSpec, saveCommissionRuleSpec, setSalesTargetSpec } from "./commissions";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) revalidatePath("/sales/commissions", "layout");
  return res;
};
const saveRule = defineAction(saveCommissionRuleSpec);
const deleteRule = defineAction(deleteCommissionRuleSpec);
const setTarget = defineAction(setSalesTargetSpec);
const markPaid = defineAction(markCommissionPaidSpec);

export async function saveCommissionRuleAction(raw: unknown) { return refresh(await saveRule(raw)); }
export async function deleteCommissionRuleAction(raw: unknown) { return refresh(await deleteRule(raw)); }
export async function setSalesTargetAction(raw: unknown) { return refresh(await setTarget(raw)); }
export async function markCommissionPaidAction(raw: unknown) { return refresh(await markPaid(raw)); }
