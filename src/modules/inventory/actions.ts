"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { adjustStockSpec, recordStockEntrySpec, setStockWarehouseSpec } from "./specs";
import { cancelTransferSpec, deleteTransferDraftSpec, receiveTransferSpec, saveTransferSpec, shipTransferSpec } from "./transfers";

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) revalidatePath("/inventory", "layout");
  return res;
};
const entry = defineAction(recordStockEntrySpec);
const adjust = defineAction(adjustStockSpec);
const warehouse = defineAction(setStockWarehouseSpec);
const saveTransfer = defineAction(saveTransferSpec);
const deleteTransfer = defineAction(deleteTransferDraftSpec);
const shipTransfer = defineAction(shipTransferSpec);
const receiveTransfer = defineAction(receiveTransferSpec);
const cancelTransfer = defineAction(cancelTransferSpec);

export async function recordStockEntryAction(raw: unknown) { return refresh(await entry(raw)); }
export async function adjustStockAction(raw: unknown) { return refresh(await adjust(raw)); }
export async function setStockWarehouseAction(raw: unknown) { return refresh(await warehouse(raw)); }
export async function saveTransferAction(raw: unknown) { return refresh(await saveTransfer(raw)); }
export async function deleteTransferDraftAction(raw: unknown) { return refresh(await deleteTransfer(raw)); }
export async function shipTransferAction(raw: unknown) { return refresh(await shipTransfer(raw)); }
export async function receiveTransferAction(raw: unknown) { return refresh(await receiveTransfer(raw)); }
export async function cancelTransferAction(raw: unknown) { return refresh(await cancelTransfer(raw)); }
