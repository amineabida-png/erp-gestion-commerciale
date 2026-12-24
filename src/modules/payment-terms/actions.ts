"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { setPurchaseInvoiceDisputeSpec, setSalesInvoiceDisputeSpec, setServiceVerifiedSpec } from "./invoice-specs";
import { updatePaymentLawSettingSpec } from "./settings";

const salesDispute = defineAction(setSalesInvoiceDisputeSpec);
const purchaseDispute = defineAction(setPurchaseInvoiceDisputeSpec);
const verified = defineAction(setServiceVerifiedSpec);
const lawSetting = defineAction(updatePaymentLawSettingSpec);

export async function setSalesInvoiceDisputeAction(raw: unknown) {
  const res = await salesDispute(raw);
  if (res.ok) revalidatePath("/sales/invoices", "layout");
  return res;
}
export async function setPurchaseInvoiceDisputeAction(raw: unknown) {
  const res = await purchaseDispute(raw);
  if (res.ok) { revalidatePath("/purchases/invoices", "layout"); revalidatePath("/reports", "layout"); }
  return res;
}
export async function setServiceVerifiedAction(raw: unknown) {
  const res = await verified(raw);
  if (res.ok) revalidatePath("/sales/invoices", "layout");
  return res;
}
export async function updatePaymentLawSettingAction(raw: unknown) {
  const res = await lawSetting(raw);
  if (res.ok) revalidatePath("/settings/company");
  return res;
}
