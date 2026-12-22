import { z } from "zod";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { appDb } from "@/platform/db/client";
import { recordAccountEvent } from "@/platform/admin/user-audit";
import { DEFAULT_MESSAGE, type ActionResult } from "@/platform/actions/errors";
import { PASSWORD_MIN_LENGTH } from "@/platform/tenancy/signup";

// "Mon compte": the signed-in user's own profile and password. User, account and session rows are not tenant data
// (a user may belong to several companies, or be the Super Admin): every query below is restricted to `userId`.

const fail = (fieldErrors: Record<string, string[]>): ActionResult<never> => ({ ok: false, error: { code: "VALIDATION", messageKey: DEFAULT_MESSAGE.VALIDATION, fieldErrors } });

const profileSchema = z.object({
  name: z.string().trim().min(2, { message: "errors.required" }).max(120),
  locale: z.enum(["fr", "ar", "en"], { message: "errors.required" }),
});

export async function updateProfile(userId: string, raw: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) return fail(z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  await appDb.user.update({ where: { id: userId }, data: parsed.data });
  return { ok: true, data: { id: userId } };
}

const passwordSchema = z.object({
  currentPassword: z.string().min(1, { message: "errors.required" }).max(128),
  newPassword: z.string().min(PASSWORD_MIN_LENGTH, { message: "errors.password_min" }).max(128),
  confirmPassword: z.string(),
}).refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "errors.password_mismatch" });

/** Checks the current password, stores the new hash and signs out every other session (the current one stays). */
export async function changePassword(userId: string, currentSessionId: string | null, raw: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = passwordSchema.safeParse(raw);
  if (!parsed.success) return fail(z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const account = await appDb.account.findFirst({ where: { userId, providerId: "credential" } });
  if (!account?.password || !(await verifyPassword({ hash: account.password, password: parsed.data.currentPassword }))) {
    return fail({ currentPassword: ["errors.current_password_wrong"] });
  }
  const hash = await hashPassword(parsed.data.newPassword);
  await appDb.$transaction(async (tx) => {
    await tx.account.update({ where: { id: account.id }, data: { password: hash } });
    await tx.session.deleteMany({ where: { userId, ...(currentSessionId ? { id: { not: currentSessionId } } : {}) } });
  });
  await recordAccountEvent(userId, "account.password_change");
  return { ok: true, data: { id: userId } };
}
