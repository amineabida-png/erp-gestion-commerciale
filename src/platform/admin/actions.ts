"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "./guard-server";
import { validateRule } from "./fiscal";
import { updatePlatformSettings } from "./settings";
import { createPlan, updatePlan } from "./plans";
import { changeTenantPlan, extendTrial, setTenantSuspended } from "./tenants";
import { cancelInvoice, issueDueInvoices, PlatformSettingsMissingError } from "./billing/issue";
import { decidePayment, recordPayment } from "./billing/payments";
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

export async function setTenantSuspendedAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await setTenantSuspended(admin.userId, raw);
  if (res.ok) revalidatePath("/admin/tenants", "layout");
  return res;
}

/** "Émettre les factures dues": same idempotent function as `npm run billing:run`. */
export async function issueDueInvoicesAction(): Promise<ActionResult<{ issued: number; free: number; errors: number }>> {
  const admin = await requirePlatformAdmin();
  try {
    const data = await issueDueInvoices(admin.userId, new Date());
    revalidatePath("/admin/billing");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof PlatformSettingsMissingError) return { ok: false, error: { code: "CONFLICT", messageKey: "errors.platform_settings_missing" } };
    throw e;
  }
}

export async function cancelInvoiceAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await cancelInvoice(admin.userId, raw);
  if (res.ok) revalidatePath("/admin/billing", "layout");
  return res;
}

export async function decidePaymentAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await decidePayment(admin.userId, raw);
  if (res.ok) revalidatePath("/admin/billing");
  return res;
}

export async function recordPaymentAction(raw: unknown) {
  const admin = await requirePlatformAdmin();
  const res = await recordPayment(admin.userId, raw);
  if (res.ok) revalidatePath("/admin/billing");
  return res;
}
