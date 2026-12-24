import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isUniqueViolation } from "@/platform/db/errors";
import type { Tx } from "@/platform/db/tenant";
import { iceSchema, ifSchema, normalizeDigits, phoneMaSchema, ribSchema } from "@/lib/morocco/identifiers";
import { escapeLike } from "@/lib/search";
import { idSchema } from "@/modules/settings/shared";
import { randomUUID } from "node:crypto";
import { decideInput, decision, paymentTermFields, resolvePaymentTerm, termView, type TermView } from "@/modules/payment-terms/terms";

export const SUPPLIERS_PAGE_SIZE = 30;

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToUndefined, schema.optional());
const text = (max: number) => opt(z.string().trim().max(max));

const supplierFields = {
  name: z.string().trim().min(2, { message: "errors.required" }).max(200),
  tradeName: text(200),
  ice: opt(iceSchema),
  ifNumber: opt(ifSchema),
  rcNumber: opt(z.string().transform(normalizeDigits).pipe(z.string().regex(/^\d{1,10}$/, { message: "errors.rc_format" }))),
  rcCity: opt(z.string().trim().min(2).max(80)),
  phone: opt(phoneMaSchema),
  email: opt(z.email({ message: "errors.email" })),
  address: text(300),
  city: text(100),
  contactName: text(120),
  bankName: opt(z.string().trim().min(2).max(100)),
  rib: opt(ribSchema),
  ...paymentTermFields,
  notes: text(2000),
};
type Rules = { rcNumber?: string; rcCity?: string; rib?: string; bankName?: string };
const rules = <T extends Rules>(c: T, ctx: z.RefinementCtx) => {
  if (c.rcNumber && !c.rcCity) ctx.addIssue({ code: "custom", path: ["rcCity"], message: "errors.rcCity_required" });
  if (c.rib && !c.bankName) ctx.addIssue({ code: "custom", path: ["bankName"], message: "errors.bankName_required" });
};

const createInput = z.object(supplierFields).superRefine(rules);
const updateInput = z.object({ id: z.uuid(), ...supplierFields }).superRefine(rules);
type CreateInput = z.output<typeof createInput>;
type UpdateInput = z.output<typeof updateInput>;

const listInput = z.object({
  q: opt(z.string().trim().max(100)),
  status: z.preprocess(blankToUndefined, z.enum(["active", "archived", "all"]).default("active")),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
});

export type SupplierRow = { id: string; code: string; name: string; ice: string | null; phone: string | null; city: string | null; active: boolean };
export type SupplierDetail = SupplierRow & {
  tradeName: string | null; ifNumber: string | null; rcNumber: string | null; rcCity: string | null; email: string | null;
  address: string | null; contactName: string | null; bankName: string | null; rib: string | null; paymentTermDays: number; term: TermView; periodicBilling: boolean; notes: string | null;
};

async function assertIceFree(tx: Tx, ice: string | undefined, exceptId?: string) {
  if (!ice) return;
  const other = await tx.supplier.findFirst({ where: { ice, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (other) throw new ActionError("CONFLICT", "errors.ice_taken", { ice: ["errors.ice_taken"] });
}

/** Next FRS-000001 code. Caller holds the tenant row lock, so concurrent creations queue. */
async function nextSupplierCode(tx: Tx): Promise<string> {
  const rows = await tx.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(substring(code FROM 5)::int) AS max FROM supplier WHERE code ~ '^FRS-[0-9]{6,9}$'`;
  return `FRS-${String((rows[0]?.max ?? 0) + 1).padStart(6, "0")}`;
}

const data = (i: Omit<UpdateInput, "id">) => ({
  name: i.name, tradeName: i.tradeName ?? null, ice: i.ice ?? null, ifNumber: i.ifNumber ?? null,
  rcNumber: i.rcNumber ?? null, rcCity: i.rcNumber ? (i.rcCity ?? null) : null, phone: i.phone ?? null, email: i.email ?? null,
  address: i.address ?? null, city: i.city ?? null, contactName: i.contactName ?? null, bankName: i.bankName ?? null, rib: i.rib ?? null,
  notes: i.notes ?? null, periodicBilling: i.periodicBilling,
});

export const listSuppliersSpec: ActionSpec<z.output<typeof listInput>, { rows: SupplierRow[]; total: number; pageSize: number }> = {
  permission: "purchases.suppliers.view",
  module: "purchases",
  input: listInput as unknown as z.ZodType<z.output<typeof listInput>>,
  handler: async ({ input, tx }) => {
    const like = input.q ? escapeLike(input.q) : undefined;
    const where = {
      ...(input.status === "all" ? {} : { active: input.status === "active" }),
      ...(like ? { OR: (["code", "name", "tradeName", "ice", "phone"] as const).map((f) => ({ [f]: { contains: like, mode: "insensitive" as const } })) } : {}),
    };
    const total = await tx.supplier.count({ where });
    const rows = await tx.supplier.findMany({
      where, orderBy: [{ name: "asc" }, { code: "asc" }],
      select: { id: true, code: true, name: true, ice: true, phone: true, city: true, active: true },
      skip: (input.page - 1) * SUPPLIERS_PAGE_SIZE, take: SUPPLIERS_PAGE_SIZE,
    });
    return { rows, total, pageSize: SUPPLIERS_PAGE_SIZE };
  },
};

export const getSupplierSpec: ActionSpec<z.infer<typeof idSchema>, SupplierDetail> = {
  permission: "purchases.suppliers.view",
  module: "purchases",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const s = await tx.supplier.findUnique({ where: { id: input.id } });
    if (!s) throw new ActionError("NOT_FOUND", "errors.notFound");
    return {
      id: s.id, code: s.code, name: s.name, ice: s.ice, phone: s.phone, city: s.city, active: s.active, tradeName: s.tradeName,
      ifNumber: s.ifNumber, rcNumber: s.rcNumber, rcCity: s.rcCity, email: s.email, address: s.address, contactName: s.contactName,
      bankName: s.bankName, rib: s.rib, paymentTermDays: s.paymentTermDays, term: await termView(tx, ctx.tenantId, s), periodicBilling: s.periodicBilling, notes: s.notes,
    };
  },
};

function uniqueConflict(e: unknown): never {
  const msg = String((e as Error)?.message ?? "") + JSON.stringify((e as { meta?: unknown })?.meta ?? {});
  if (/ice/.test(msg)) throw new ActionError("CONFLICT", "errors.ice_taken", { ice: ["errors.ice_taken"] });
  throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
}

export const createSupplierSpec: ActionSpec<CreateInput, { id: string; code: string }> = {
  permission: "purchases.suppliers.create",
  module: "purchases",
  input: createInput as unknown as z.ZodType<CreateInput>,
  handler: async ({ ctx, input, tx }) => {
    // Serialises creations per tenant: generated codes and duplicate checks cannot race.
    await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${ctx.tenantId}::uuid FOR UPDATE`;
    await assertIceFree(tx, input.ice);
    const code = await nextSupplierCode(tx);
    try {
      const id = randomUUID();
      const term = await resolvePaymentTerm(tx, ctx, { entityType: "SUPPLIER", entityId: id, input });
      const s = await tx.supplier.create({ data: { id, tenantId: ctx.tenantId, code, ...data(input), ...term } });
      await recordAudit(tx, ctx, { action: "supplier.create", entity: "supplier", entityId: s.id, after: s });
      return { id: s.id, code };
    } catch (e) {
      if (isUniqueViolation(e)) uniqueConflict(e);
      throw e;
    }
  },
};

export const updateSupplierSpec: ActionSpec<UpdateInput, { id: string }> = {
  permission: "purchases.suppliers.update",
  module: "purchases",
  input: updateInput as unknown as z.ZodType<UpdateInput>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.supplier.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    await assertIceFree(tx, input.ice, input.id);
    try {
      const { id, ...rest } = input;
      const term = await resolvePaymentTerm(tx, ctx, { entityType: "SUPPLIER", entityId: id, input, before });
      const after = await tx.supplier.update({ where: { id }, data: { ...data(rest), ...term } });
      await recordAudit(tx, ctx, { action: "supplier.update", entity: "supplier", entityId: id, before, after });
      return { id };
    } catch (e) {
      if (isUniqueViolation(e)) uniqueConflict(e);
      throw e;
    }
  },
};

const activeInput = z.object({ id: z.uuid(), active: z.boolean() });
export const setSupplierActiveSpec: ActionSpec<z.infer<typeof activeInput>, { id: string }> = {
  permission: "purchases.suppliers.delete",
  module: "purchases",
  input: activeInput,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.supplier.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.supplier.update({ where: { id: input.id }, data: { active: input.active } });
    await recordAudit(tx, ctx, { action: input.active ? "supplier.restore" : "supplier.archive", entity: "supplier", entityId: input.id, before, after });
    return { id: input.id };
  },
};

/** Verification of a scanned payment-term convention (over 60 days): validated, it applies; rejected, 60 days apply. */
export const decideSupplierTermSpec: ActionSpec<z.output<typeof decideInput>, { id: string }> = {
  permission: "purchases.suppliers.validate",
  module: "purchases",
  input: decideInput,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.supplier.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.supplier.update({ where: { id: input.id }, data: decision(before, input.verdict, ctx) });
    await recordAudit(tx, ctx, { action: `supplier.payment_term.${input.verdict.toLowerCase()}`, entity: "supplier", entityId: input.id, before, after });
    return { id: input.id };
  },
};
