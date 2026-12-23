"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionFailure, ActionResult } from "@/platform/actions/errors";
import { purchaseSpecs } from "./specs";
import { purchaseWorkflow } from "./validate";
import { purchaseTransform } from "./transform";
import { PURCHASE_DOC_TYPES, type PurchaseDocType } from "./types";

// The document type comes from the browser: it is checked against the known list before any action runs.
const asType = (t: unknown): PurchaseDocType | null => (PURCHASE_DOC_TYPES as readonly unknown[]).includes(t) ? (t as PurchaseDocType) : null;
const badType: { ok: false; error: ActionFailure } = { ok: false, error: { code: "VALIDATION", messageKey: "errors.validation" } };

const refresh = <O,>(res: ActionResult<O>) => {
  if (res.ok) { revalidatePath("/purchases", "layout"); revalidatePath("/inventory", "layout"); }
  return res;
};

const create = Object.fromEntries(PURCHASE_DOC_TYPES.map((t) => [t, defineAction(purchaseSpecs[t].createDraft)]));
const update = Object.fromEntries(PURCHASE_DOC_TYPES.map((t) => [t, defineAction(purchaseSpecs[t].updateDraft)]));
const remove = Object.fromEntries(PURCHASE_DOC_TYPES.map((t) => [t, defineAction(purchaseSpecs[t].deleteDraft)]));
const validate = Object.fromEntries(PURCHASE_DOC_TYPES.map((t) => [t, defineAction(purchaseWorkflow[t].validate)]));
const cancel = Object.fromEntries(PURCHASE_DOC_TYPES.flatMap((t) => { const c = purchaseWorkflow[t].cancel; return c ? [[t, defineAction(c)]] : []; }));
const transform = Object.fromEntries(Object.entries(purchaseTransform).map(([t, spec]) => [t, defineAction(spec)]));

export async function createPurchaseDraftAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(await create[t](raw)) : badType;
}
export async function updatePurchaseDraftAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(await update[t](raw)) : badType;
}
export async function deletePurchaseDraftAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(await remove[t](raw)) : badType;
}
export async function validatePurchaseDocumentAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(await validate[t](raw)) : badType;
}
export async function cancelPurchaseDocumentAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t && cancel[t] ? refresh(await cancel[t](raw)) : badType;
}
export async function transformPurchaseDocumentAction(target: unknown, raw: unknown) {
  const t = asType(target);
  return t && transform[t] ? refresh(await transform[t](raw)) : badType;
}
