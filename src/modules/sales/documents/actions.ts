"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionFailure, ActionResult } from "@/platform/actions/errors";
import { salesSpecs } from "./specs";
import { salesWorkflow } from "./validate";
import { salesTransform } from "./transform";
import { SALES_DOC_CONFIG, SALES_DOC_TYPES, type SalesDocType } from "./types";

// The document type comes from the browser: it is checked against the known list before any action runs.
const asType = (t: unknown): SalesDocType | null => (SALES_DOC_TYPES as readonly unknown[]).includes(t) ? (t as SalesDocType) : null;
const badType: { ok: false; error: ActionFailure } = { ok: false, error: { code: "VALIDATION", messageKey: "errors.validation" } };

const refresh = <O,>(type: SalesDocType, res: ActionResult<O>) => {
  if (res.ok) revalidatePath(`/sales/${SALES_DOC_CONFIG[type].slug}`, "layout");
  return res;
};

const create = Object.fromEntries(SALES_DOC_TYPES.map((t) => [t, defineAction(salesSpecs[t].createDraft)]));
const update = Object.fromEntries(SALES_DOC_TYPES.map((t) => [t, defineAction(salesSpecs[t].updateDraft)]));
const remove = Object.fromEntries(SALES_DOC_TYPES.map((t) => [t, defineAction(salesSpecs[t].deleteDraft)]));
const validate = Object.fromEntries(SALES_DOC_TYPES.map((t) => [t, defineAction(salesWorkflow[t].validate)]));
const cancel = Object.fromEntries(SALES_DOC_TYPES.flatMap((t) => { const c = salesWorkflow[t].cancel; return c ? [[t, defineAction(c)]] : []; }));
const transform = Object.fromEntries(Object.entries(salesTransform).map(([t, spec]) => [t, defineAction(spec)]));

export async function createSalesDraftAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(t, await create[t](raw)) : badType;
}
export async function updateSalesDraftAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(t, await update[t](raw)) : badType;
}
export async function deleteSalesDraftAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(t, await remove[t](raw)) : badType;
}
export async function validateSalesDocumentAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t ? refresh(t, await validate[t](raw)) : badType;
}
export async function cancelSalesDocumentAction(type: unknown, raw: unknown) {
  const t = asType(type);
  return t && cancel[t] ? refresh(t, await cancel[t](raw)) : badType;
}
export async function transformSalesDocumentAction(target: unknown, raw: unknown) {
  const t = asType(target);
  return t && transform[t] ? refresh(t, await transform[t](raw)) : badType;
}
