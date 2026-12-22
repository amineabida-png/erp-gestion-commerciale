"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "./guard-server";
import { validateRule } from "./fiscal";
import { updatePlatformSettings } from "./settings";
import { createPlan, updatePlan } from "./plans";
import { changeTenantPlan, createTenantByAdmin, extendTrial, setTenantActive } from "./tenants";
import { cancelVoucher, createVoucher, markVoucherPaid } from "./vouchers";
import { revalidatePath } from "next/cache";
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

// Tenant management: each action re-checks the admin and refreshes the tenant page.
export async function changeTenantPlanAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await changeTenantPlan(admin.userId, raw);
  if (res.ok) revalidatePath(`/admin/tenants/${res.data.id}`);
  return res;
}

export async function extendTrialAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await extendTrial(admin.userId, raw);
  if (res.ok) revalidatePath("/admin/tenants", "layout");
  return res;
}

export async function setTenantActiveAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await setTenantActive(admin.userId, raw);
  if (res.ok) revalidatePath("/admin/tenants", "layout");
  return res;
}

export async function createTenantByAdminAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await createTenantByAdmin(admin.userId, raw);
  if (res.ok) revalidatePath("/admin", "layout");
  return res;
}

// "Bons pour": created, marked paid or cancelled by the Super Admin only.
export async function createVoucherAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await createVoucher(admin.userId, raw);
  if (res.ok) revalidatePath("/admin", "layout");
  return res;
}

export async function markVoucherPaidAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await markVoucherPaid(admin.userId, raw);
  if (res.ok) revalidatePath("/admin", "layout");
  return res;
}

export async function cancelVoucherAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await cancelVoucher(admin.userId, raw);
  if (res.ok) revalidatePath("/admin", "layout");
  return res;
}
