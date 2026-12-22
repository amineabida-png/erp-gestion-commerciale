import { z } from "zod";
import { platformDb } from "./db";
import { isPlatformAdmin } from "./guard";
import { DEFAULT_MESSAGE, type ActionResult } from "@/platform/actions/errors";
import { iceSchema, ifSchema, normalizeDigits, phoneMaSchema, tpSchema } from "@/lib/morocco/identifiers";

const optional = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());
const intIn = (min: number, max: number, key: string) =>
  z.coerce.number({ message: key }).int({ message: key }).min(min, { message: key }).max(max, { message: key });

// Issuer profile printed on every subscription invoice (spec §10 bis). The mandatory identifiers
// (ICE, IF, RC + city, address) are required; the RIB is required because payment is by transfer or cheque.
// RIB: 24 digits (bank 3 + city 3 + account 16 + key 2). Only the format is checked: the key algorithm
// was not verified against an official source.
export const platformSettingsSchema = z.object({
  legalName: z.string().trim().min(2, { message: "errors.required" }).max(200),
  ice: iceSchema,
  taxId: ifSchema,
  rc: z.string().transform(normalizeDigits).pipe(z.string().regex(/^\d{1,10}$/, { message: "errors.rc_format" })),
  rcCity: z.string().trim().min(2, { message: "errors.required" }).max(80),
  tp: optional(tpSchema),
  address: z.string().trim().min(5, { message: "errors.required" }).max(300),
  city: z.string().trim().min(2, { message: "errors.required" }).max(100),
  email: optional(z.email({ message: "errors.email_format" }).max(200)),
  phone: optional(phoneMaSchema),
  bankName: z.string().trim().min(2, { message: "errors.required" }).max(120),
  rib: z.string().transform(normalizeDigits).pipe(z.string().regex(/^\d{24}$/, { message: "errors.rib_format" })),
  invoiceDueDays: intIn(1, 90, "errors.due_days_range"),
  graceDays: intIn(0, 60, "errors.grace_days_range"),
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
  const data = { tp: null, email: null, phone: null, ...parsed.data };
  return platformDb.$transaction(async (tx) => {
    const before = await tx.platformSetting.findUnique({ where: { id: 1 } });
    const after = await tx.platformSetting.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    await tx.auditLog.create({
      data: { tenantId: null, userId: adminUserId, action: "platform_settings.update", entity: "platform_setting", entityId: "1", before: before ?? undefined, after },
    });
    return { ok: true as const, data: { id: 1 } };
  });
}
