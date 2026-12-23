import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { cnssSchema, iceSchema, ifSchema, phoneMaSchema, tpSchema, normalizeDigits } from "@/lib/morocco/identifiers";
import { saveTenantFile, sniffImageType } from "@/platform/files/storage";

import { LEGAL_FORMS } from "./legal-forms";
export { LEGAL_FORMS };
export const LOGO_MAX_BYTES = 1024 * 1024;

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema.optional());

export const companyProfileSchema = z
  .object({
    legalName: z.string().trim().min(2, { message: "errors.required" }).max(200),
    tradeName: optional(z.string().trim().max(200)),
    legalForm: optional(z.enum(LEGAL_FORMS)),
    ice: iceSchema,
    ifNumber: optional(ifSchema),
    rcNumber: optional(z.string().transform(normalizeDigits).pipe(z.string().regex(/^\d{1,10}$/, { message: "errors.rc_format" }))),
    rcCity: optional(z.string().trim().min(2).max(80)),
    tpNumber: optional(tpSchema),
    cnssNumber: optional(cnssSchema),
    capitalMad: optional(z.string().trim().regex(/^\d{1,16}(\.\d{1,2})?$/, { message: "errors.amount_format" })),
    address: optional(z.string().trim().max(300)),
    city: z.string().trim().min(2, { message: "errors.required" }).max(100),
    phone: optional(phoneMaSchema),
    email: optional(z.email({ message: "errors.email" })),
    website: optional(z.url({ protocol: /^https?$/, message: "errors.url" })),
    bankName: optional(z.string().trim().min(2).max(100)),
    // Moroccan RIB: 24 digits (bank, city, account, key); spaces and dashes typed by the user are dropped.
    rib: optional(z.string().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{24}$/, { message: "errors.rib_format" }))),
    ticketFooter: optional(z.string().trim().max(120)),
  })
  .refine((p) => !p.rcNumber || !!p.rcCity, { path: ["rcCity"], message: "errors.rcCity_required" })
  .refine((p) => !p.rib || !!p.bankName, { path: ["bankName"], message: "errors.bankName_required" });

export type CompanyProfileInput = z.input<typeof companyProfileSchema>;

export const getCompanyProfileSpec: ActionSpec<Record<string, never>, NonNullable<Awaited<ReturnType<typeof loadProfile>>>> = {
  permission: "settings.company.view",
  input: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) => {
    const p = await loadProfile(tx);
    if (!p) throw new ActionError("NOT_FOUND", "errors.notFound");
    return p;
  },
};

async function loadProfile(tx: Parameters<ActionSpec<unknown, unknown>["handler"]>[0]["tx"]) {
  return tx.companyProfile.findFirst();
}

export const updateCompanyProfileSpec: ActionSpec<z.output<typeof companyProfileSchema>, { id: string }> = {
  permission: "settings.company.update",
  input: companyProfileSchema as unknown as z.ZodType<z.output<typeof companyProfileSchema>>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.companyProfile.findFirstOrThrow();
    const data = {
      legalName: input.legalName,
      tradeName: input.tradeName ?? null,
      legalForm: input.legalForm ?? null,
      ice: input.ice,
      ifNumber: input.ifNumber ?? null,
      rcNumber: input.rcNumber ?? null,
      rcCity: input.rcCity ?? null,
      tpNumber: input.tpNumber ?? null,
      cnssNumber: input.cnssNumber ?? null,
      capitalMad: input.capitalMad ?? null,
      address: input.address ?? null,
      city: input.city,
      phone: input.phone ?? null,
      email: input.email ?? null,
      website: input.website ?? null,
      bankName: input.bankName ?? null,
      rib: input.rib ?? null,
      ticketFooter: input.ticketFooter ?? null,
    };
    const after = await tx.companyProfile.update({ where: { id: before.id }, data });
    // Keep the tenant display name aligned with the legal name.
    await tx.tenant.update({ where: { id: ctx.tenantId }, data: { name: input.tradeName || input.legalName } });
    await recordAudit(tx, ctx, { action: "company.update", entity: "company_profile", entityId: after.id, before, after });
    return { id: after.id };
  },
};

const logoInput = z.object({ file: z.instanceof(File, { message: "errors.required" }) });

export const uploadCompanyLogoSpec: ActionSpec<z.infer<typeof logoInput>, { key: string }> = {
  permission: "settings.company.update",
  input: logoInput,
  handler: async ({ ctx, input, tx }) => {
    if (input.file.size > LOGO_MAX_BYTES) throw new ActionError("VALIDATION", "errors.validation", { file: ["errors.fileTooLarge"] });
    const bytes = new Uint8Array(await input.file.arrayBuffer());
    const type = sniffImageType(bytes);
    if (!type) throw new ActionError("VALIDATION", "errors.validation", { file: ["errors.fileType"] });
    const before = await tx.companyProfile.findFirstOrThrow();
    const key = await saveTenantFile(ctx.tenantId, "logo", bytes, type);
    await tx.companyProfile.update({ where: { id: before.id }, data: { logoFileKey: key } });
    await recordAudit(tx, ctx, { action: "company.logo", entity: "company_profile", entityId: before.id, before: { logoFileKey: before.logoFileKey }, after: { logoFileKey: key } });
    return { key };
  },
};
