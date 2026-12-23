"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { cancelSupplierPaymentSpec, createSupplierPaymentSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) { revalidatePath("/purchases", "layout"); revalidatePath("/cash", "layout"); }
  return res;
};
const create = defineAction(createSupplierPaymentSpec);
const cancel = defineAction(cancelSupplierPaymentSpec);

export async function createSupplierPaymentAction(raw: unknown) { return refresh(await create(raw)); }
export async function cancelSupplierPaymentAction(raw: unknown) { return refresh(await cancel(raw)); }
