"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import { importDataSpec, previewImportSpec } from "./specs";

const _preview = defineAction(previewImportSpec);
const _import = defineAction(importDataSpec);
const fields = (fd: FormData) => ({ type: fd.get("type"), file: fd.get("file") });

export async function previewImportAction(fd: FormData) { return _preview(fields(fd)); }
export async function importDataAction(fd: FormData) {
  const res = await _import(fields(fd));
  if (res.ok && res.data.imported > 0) revalidatePath("/", "layout");
  return res;
}
