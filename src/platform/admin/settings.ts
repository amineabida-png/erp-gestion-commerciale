import { z } from "zod";
import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import { DEFAULT_MESSAGE, type ActionResult } from "@/platform/actions/errors";
import { phoneMaSchema } from "@/lib/morocco/identifiers";

const optional = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());

// No subscription invoicing for now (owner's decision, 22/12/2026): the platform only keeps what a company needs to
// pay a "bon pour" (bank account, Wafacash / Cashplus beneficiary…) and a contact. Nothing here is mandatory.
export const platformSettingsSchema = z.object({
  paymentInstructions: optional(z.string().trim().max(2000)),
  email: optional(z.email({ message: "errors.email_format" }).max(200)),
  phone: optional(phoneMaSchema),
});
export type PlatformSettingsInput = z.output<typeof platformSettingsSchema>;

export async function getPlatformSettings() {
  return platformDb.platformSetting.findUnique({ where: { id: 1 } });
}

export async function updatePlatformSettings(adminUserId: string, raw: unknown): Promise<ActionResult<{ id: number }>> {
  if (!(await isPlatformAdmin(adminUserId))) return { ok: false, error: { code: "FORBIDDEN", messageKey: DEFAULT_MESSAGE.FORBIDDEN } };
  const parsed = platformSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION", messageKey: DEFAULT_MESSAGE.VALIDATION, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> } };
  }
  const data = { paymentInstructions: null, email: null, phone: null, ...parsed.data };
  return platformDb.$transaction(async (tx) => {
    const before = await tx.platformSetting.findUnique({ where: { id: 1 } });
    const after = await tx.platformSetting.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    await tx.auditLog.create({
      data: { tenantId: null, userId: adminUserId, action: "platform_settings.update", entity: "platform_setting", entityId: "1", before: before ?? undefined, after },
    });
    return { ok: true as const, data: { id: 1 } };
  });
}
