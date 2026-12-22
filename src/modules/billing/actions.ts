"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { declarePaymentSpec } from "./specs";

const declare = defineAction(declarePaymentSpec);

export async function declarePaymentAction(raw: unknown) {
  const res = await declare(raw);
  if (res.ok) revalidatePath("/settings/subscription");
  return res;
}
