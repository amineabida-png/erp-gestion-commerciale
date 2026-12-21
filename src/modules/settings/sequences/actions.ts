"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { listSequencesSpec, updateSequenceFormatSpec } from "./specs";

const _listSequences = defineAction(listSequencesSpec);
export async function listSequencesAction(raw: unknown) {
  const res = await _listSequences(raw);
  return res;
}

const _updateSequenceFormat = defineAction(updateSequenceFormatSpec);
export async function updateSequenceFormatAction(raw: unknown) {
  const res = await _updateSequenceFormat(raw);
  if (res.ok) revalidatePath("/settings/sequences");
  return res;
}

