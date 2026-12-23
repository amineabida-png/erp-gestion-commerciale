"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { createManualEntrySpec, reverseManualEntrySpec } from "./manual";
import { autoLetterSpec, letterLinesSpec, unletterSpec } from "./lettering";
import { autoMatchStatementSpec, importBankStatementSpec, matchBankLineSpec, unmatchBankLineSpec } from "./bank";
import { fileVatReturnSpec, updateVatSettingsSpec } from "./vat";

const refresh = () => revalidatePath("/accounting", "layout");

const _createManualEntry = defineAction(createManualEntrySpec);
export async function createManualEntryAction(raw: unknown) {
  const res = await _createManualEntry(raw);
  if (res.ok) refresh();
  return res;
}

const _reverseManualEntry = defineAction(reverseManualEntrySpec);
export async function reverseManualEntryAction(raw: unknown) {
  const res = await _reverseManualEntry(raw);
  if (res.ok) refresh();
  return res;
}

const _letterLines = defineAction(letterLinesSpec);
export async function letterLinesAction(raw: unknown) {
  const res = await _letterLines(raw);
  if (res.ok) refresh();
  return res;
}

const _autoLetter = defineAction(autoLetterSpec);
export async function autoLetterAction(raw: unknown) {
  const res = await _autoLetter(raw);
  if (res.ok) refresh();
  return res;
}

const _unletter = defineAction(unletterSpec);
export async function unletterAction(raw: unknown) {
  const res = await _unletter(raw);
  if (res.ok) refresh();
  return res;
}

const _importBankStatement = defineAction(importBankStatementSpec);
export async function importBankStatementAction(raw: unknown) {
  const res = await _importBankStatement(raw);
  if (res.ok) refresh();
  return res;
}

const _matchBankLine = defineAction(matchBankLineSpec);
export async function matchBankLineAction(raw: unknown) {
  const res = await _matchBankLine(raw);
  if (res.ok) refresh();
  return res;
}

const _unmatchBankLine = defineAction(unmatchBankLineSpec);
export async function unmatchBankLineAction(raw: unknown) {
  const res = await _unmatchBankLine(raw);
  if (res.ok) refresh();
  return res;
}

const _autoMatchStatement = defineAction(autoMatchStatementSpec);
export async function autoMatchStatementAction(raw: unknown) {
  const res = await _autoMatchStatement(raw);
  if (res.ok) refresh();
  return res;
}

const _updateVatSettings = defineAction(updateVatSettingsSpec);
export async function updateVatSettingsAction(raw: unknown) {
  const res = await _updateVatSettings(raw);
  if (res.ok) refresh();
  return res;
}

const _fileVatReturn = defineAction(fileVatReturnSpec);
export async function fileVatReturnAction(raw: unknown) {
  const res = await _fileVatReturn(raw);
  if (res.ok) refresh();
  return res;
}
