"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { listFiscalYearsSpec, createFiscalYearSpec, closeFiscalYearSpec, reopenFiscalYearSpec } from "./specs";

const _listFiscalYears = defineAction(listFiscalYearsSpec);
export async function listFiscalYearsAction(raw: unknown) {
  const res = await _listFiscalYears(raw);
  return res;
}

const _createFiscalYear = defineAction(createFiscalYearSpec);
export async function createFiscalYearAction(raw: unknown) {
  const res = await _createFiscalYear(raw);
  if (res.ok) revalidatePath("/settings/fiscal-years");
  return res;
}

const _closeFiscalYear = defineAction(closeFiscalYearSpec);
export async function closeFiscalYearAction(raw: unknown) {
  const res = await _closeFiscalYear(raw);
  if (res.ok) { revalidatePath("/settings/fiscal-years"); revalidatePath("/accounting", "layout"); }
  return res;
}

const _reopenFiscalYear = defineAction(reopenFiscalYearSpec);
export async function reopenFiscalYearAction(raw: unknown) {
  const res = await _reopenFiscalYear(raw);
  if (res.ok) { revalidatePath("/settings/fiscal-years"); revalidatePath("/accounting", "layout"); }
  return res;
}

