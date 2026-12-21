"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { setTenantModuleSpec } from "./specs";

const setTenantModule = defineAction(setTenantModuleSpec);

export async function setTenantModuleAction(raw: unknown) {
  const res = await setTenantModule(raw);
  if (res.ok) revalidatePath("/settings/modules");
  return res;
}
