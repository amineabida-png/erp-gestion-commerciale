"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { getCompanyProfileSpec, updateCompanyProfileSpec, uploadCompanyLogoSpec } from "./specs";
import { updateCashStampSettingSpec } from "./cash-stamp";
import { updateActivitySettingSpec } from "./activity";

const update = defineAction(updateCompanyProfileSpec);
const upload = defineAction(uploadCompanyLogoSpec);
const get = defineAction(getCompanyProfileSpec);

export async function getCompanyProfileAction() {
  return get({});
}

export async function updateCompanyProfileAction(raw: unknown) {
  const res = await update(raw);
  if (res.ok) revalidatePath("/settings/company");
  return res;
}

export async function uploadCompanyLogoAction(formData: FormData) {
  const res = await upload({ file: formData.get("file") });
  if (res.ok) revalidatePath("/settings/company");
  return res;
}

const updateStamp = defineAction(updateCashStampSettingSpec);
export async function updateCashStampSettingAction(raw: unknown) {
  const res = await updateStamp(raw);
  if (res.ok) revalidatePath("/settings/company");
  return res;
}

const updateActivity = defineAction(updateActivitySettingSpec);
export async function updateActivitySettingAction(raw: unknown) {
  const res = await updateActivity(raw);
  // The menu (deliveries, receipts, stock) depends on the stock choice: refresh every page.
  if (res.ok) revalidatePath("/", "layout");
  return res;
}
