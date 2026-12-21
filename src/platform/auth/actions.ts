"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { clientIp, getSessionOrNull } from "./request-context";
import { switchActiveTenant } from "./context";
import { createTenantWithOwner, SignupError } from "@/platform/tenancy/signup";
import { hitRateLimit } from "@/platform/security/rate-limit";

export type FormState = { error?: string; fieldErrors?: Record<string, string[]> } | undefined;

export async function signupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const h = await headers();
  if (!(await hitRateLimit(`signup:${clientIp(h) ?? "unknown"}`, 3600, 5))) {
    return { error: "errors.tooManyAttempts" };
  }
  const input = {
    legalName: String(formData.get("legalName") ?? ""),
    ice: String(formData.get("ice") ?? ""),
    city: String(formData.get("city") ?? ""),
    ownerName: String(formData.get("ownerName") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    locale: (["fr", "ar", "en"].includes(String(formData.get("locale"))) ? formData.get("locale") : "fr") as "fr" | "ar" | "en",
  };
  try {
    await createTenantWithOwner(input);
  } catch (e) {
    if (e instanceof SignupError) {
      if (e.code === "NO_PLAN") return { error: "errors.noPlan" };
      return { fieldErrors: e.fieldErrors };
    }
    console.error("signup failed", e);
    return { error: "errors.generic" };
  }
  await auth.api.signInEmail({ body: { email: input.email.trim().toLowerCase(), password: input.password }, headers: h });
  redirect("/");
}

export async function switchTenantAction(formData: FormData): Promise<void> {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const tenantId = String(formData.get("tenantId") ?? "");
  try {
    await switchActiveTenant({ userId: session.user.id, sessionId: session.session.id, tenantId });
  } catch {
    redirect("/select-company");
  }
  redirect("/");
}
