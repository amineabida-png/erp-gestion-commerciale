"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { cancelExpenseSpec, createExpenseSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) { revalidatePath("/expenses", "layout"); revalidatePath("/cash", "layout"); }
  return res;
};
const create = defineAction(createExpenseSpec);
const cancel = defineAction(cancelExpenseSpec);

export async function createExpenseAction(raw: unknown) { return refresh(await create(raw)); }
export async function cancelExpenseAction(raw: unknown) { return refresh(await cancel(raw)); }
