"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { listWarehousesSpec, createWarehouseSpec, updateWarehouseSpec, archiveWarehouseSpec } from "./specs";

const _listWarehouses = defineAction(listWarehousesSpec);
export async function listWarehousesAction(raw: unknown) {
  const res = await _listWarehouses(raw);
  return res;
}

const _createWarehouse = defineAction(createWarehouseSpec);
export async function createWarehouseAction(raw: unknown) {
  const res = await _createWarehouse(raw);
  if (res.ok) revalidatePath("/settings/warehouses");
  return res;
}

const _updateWarehouse = defineAction(updateWarehouseSpec);
export async function updateWarehouseAction(raw: unknown) {
  const res = await _updateWarehouse(raw);
  if (res.ok) revalidatePath("/settings/warehouses");
  return res;
}

const _archiveWarehouse = defineAction(archiveWarehouseSpec);
export async function archiveWarehouseAction(raw: unknown) {
  const res = await _archiveWarehouse(raw);
  if (res.ok) revalidatePath("/settings/warehouses");
  return res;
}

