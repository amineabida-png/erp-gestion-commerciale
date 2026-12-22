"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { adjustStockSpec, recordStockEntrySpec, setStockWarehouseSpec } from "./specs";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) revalidatePath("/inventory", "layout");
  return res;
};
const entry = defineAction(recordStockEntrySpec);
const adjust = defineAction(adjustStockSpec);
const warehouse = defineAction(setStockWarehouseSpec);

export async function recordStockEntryAction(raw: unknown) { return refresh(await entry(raw)); }
export async function adjustStockAction(raw: unknown) { return refresh(await adjust(raw)); }
export async function setStockWarehouseAction(raw: unknown) { return refresh(await warehouse(raw)); }
