"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { deleteCustomerCategorySpec, deletePriceRuleSpec, saveCustomerCategorySpec, savePriceRuleSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => { if (res.ok) revalidatePath("/customers", "layout"); return res; };
const _saveCat = defineAction(saveCustomerCategorySpec);
const _delCat = defineAction(deleteCustomerCategorySpec);
const _saveRule = defineAction(savePriceRuleSpec);
const _delRule = defineAction(deletePriceRuleSpec);
export async function saveCustomerCategoryAction(raw: unknown) { return refresh(await _saveCat(raw)); }
export async function deleteCustomerCategoryAction(raw: unknown) { return refresh(await _delCat(raw)); }
export async function savePriceRuleAction(raw: unknown) { return refresh(await _saveRule(raw)); }
export async function deletePriceRuleAction(raw: unknown) { return refresh(await _delRule(raw)); }
