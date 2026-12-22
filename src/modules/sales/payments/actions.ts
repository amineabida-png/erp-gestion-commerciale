"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { cancelPaymentSpec, createPaymentSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) { revalidatePath("/sales", "layout"); revalidatePath("/cash", "layout"); }
  return res;
};
const create = defineAction(createPaymentSpec);
const cancel = defineAction(cancelPaymentSpec);

export async function createPaymentAction(raw: unknown) { return refresh(await create(raw)); }
export async function cancelPaymentAction(raw: unknown) { return refresh(await cancel(raw)); }
