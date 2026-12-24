"use server";

import { revalidatePath } from "next/cache";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/platform/actions/errors";
import { attachmentSpecs, isAttachmentTarget } from "./specs";

async function run<O>(target: string, pick: "upload" | "remove", raw: unknown): Promise<ActionResult<O>> {
  if (!isAttachmentTarget(target)) return { ok: false, error: { code: "NOT_FOUND", messageKey: "errors.notFound" } };
  const res = (await defineAction(attachmentSpecs[target][pick] as never)(raw)) as ActionResult<O>;
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function uploadAttachmentAction(target: string, raw: unknown) { return run<{ id: string }>(target, "upload", raw); }
export async function removeAttachmentAction(target: string, raw: unknown) { return run<{ id: string }>(target, "remove", raw); }
