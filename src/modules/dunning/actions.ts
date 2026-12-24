"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { recordDunningSpec } from "./specs";

const _record = defineAction(recordDunningSpec);
export async function recordDunningAction(raw: unknown) {
  const res = await _record(raw);
  if (res.ok) revalidatePath("/sales/dunning");
  return res;
}
