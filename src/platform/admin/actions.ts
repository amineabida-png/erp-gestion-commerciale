"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "./guard-server";
import { validateRule } from "./fiscal";
import { updatePlatformSettings } from "./settings";
import { createPlan, updatePlan } from "./plans";
import { endSupportSession, startSupportSession } from "./support";
import { clientIp } from "@/platform/auth/request-context";
import type { ActionResult } from "@/platform/actions/errors";

export async function validateRuleAction(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const admin = await requirePlatformAdmin();
  return validateRule(admin.userId, raw);
}

export async function startSupportSessionAction(formData: FormData): Promise<void> {
  const admin = await requirePlatformAdmin();
  const h = await headers();
  const res = await startSupportSession({
    adminUserId: admin.userId, sessionId: admin.sessionId, tenantId: String(formData.get("tenantId") ?? ""),
    ip: clientIp(h), userAgent: h.get("user-agent"),
  });
  redirect(res.ok ? "/" : "/admin/support?error=1");
}

export async function endSupportSessionAction(): Promise<void> {
  const admin = await requirePlatformAdmin();
  await endSupportSession({ adminUserId: admin.userId, sessionId: admin.sessionId });
  redirect("/admin/support");
}

export async function updatePlatformSettingsAction(raw: unknown): Promise<ActionResult<{ id: number }>> {
  const admin = await requirePlatformAdmin();
  return updatePlatformSettings(admin.userId, raw);
}

export async function createPlanAction(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const admin = await requirePlatformAdmin();
  return createPlan(admin.userId, raw);
}

export async function updatePlanAction(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const admin = await requirePlatformAdmin();
  return updatePlan(admin.userId, raw);
}
