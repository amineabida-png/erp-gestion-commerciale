import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isUniqueViolation } from "@/platform/db/errors";
import type { Tx } from "@/platform/db/tenant";
import type { RequestContext } from "@/platform/auth/context";
import { can } from "@/platform/permissions/can";
import { iceSchema, ifSchema, normalizeDigits, phoneMaSchema } from "@/lib/morocco/identifiers";
import { madAmountSchema } from "@/lib/money";
import { escapeLike } from "@/lib/search";
import { idSchema } from "@/modules/settings/shared";
import { randomUUID } from "node:crypto";
import { decideInput, decision, paymentTermFields, resolvePaymentTerm, termView, type TermView } from "@/modules/payment-terms/terms";

export const CUSTOMERS_PAGE_SIZE = 30;

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToUndefined, schema.optional());
const text = (max: number) => opt(z.string().trim().max(max));

const customerFields = {
  kind: z.enum(["COMPANY", "INDIVIDUAL"], { message: "errors.required" }),
  name: z.string().trim().min(2, { message: "errors.required" }).max(200),
  tradeName: text(200),
  ice: opt(iceSchema),
  ifNumber: opt(ifSchema),
  rcNumber: opt(z.string().transform(normalizeDigits).pipe(z.string().regex(/^\d{1,10}$/, { message: "errors.rc_format" }))),
  rcCity: opt(z.string().trim().min(2).max(80)),
  phone: opt(phoneMaSchema),
  email: opt(z.email({ message: "errors.email" })),
  billingAddress: text(300),
  billingCity: text(100),
  deliveryAddress: text(300),
  deliveryCity: text(100),
  ...paymentTermFields,
  /** Loi 69-21, art. 78-2 al. 3: public establishment (the term runs from the verification of the service). */
  isPublicEntity: z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean()),
  creditLimitMad: opt(madAmountSchema(12)),
  salesRepId: opt(z.uuid()),
  /** Wave D. undefined = not sent (kept as is); "" = none. Changing it needs catalog.prices.update (it changes prices). */
  categoryId: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable().optional()),
  notes: text(2000),
};

type CustomerFields = { kind: "COMPANY" | "INDIVIDUAL"; ice?: string; rcNumber?: string; rcCity?: string };
const companyRules = <T extends CustomerFields>(c: T, ctx: z.RefinementCtx) => {
  if (c.kind === "COMPANY" && !c.ice) ctx.addIssue({ code: "custom", path: ["ice"], message: "errors.ice_required" });
  if (c.rcNumber && !c.rcCity) ctx.addIssue({ code: "custom", path: ["rcCity"], message: "errors.rcCity_required" });
};

const customerCode = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z0-9_-]{2,20}$/, { message: "errors.customer_code_format" }));

const createInput = z.object({ code: opt(customerCode), ...customerFields }).superRefine(companyRules);
const updateInput = z.object({ id: z.uuid(), ...customerFields }).superRefine(companyRules);
type CreateInput = z.output<typeof createInput>;
type UpdateInput = z.output<typeof updateInput>;

const listInput = z.object({
  q: opt(z.string().trim().max(100)),
  status: z.preprocess(blankToUndefined, z.enum(["active", "archived", "all"]).default("active")),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
});

const contactFields = {
  name: z.string().trim().min(2, { message: "errors.required" }).max(120),
  jobTitle: text(120),
  phone: opt(phoneMaSchema),
  email: opt(z.email({ message: "errors.email" })),
};
const addContactInput = z.object({ customerId: z.uuid(), ...contactFields });
const updateContactInput = z.object({ id: z.uuid(), ...contactFields });

export type CustomerRow = {
  id: string; code: string; kind: "COMPANY" | "INDIVIDUAL"; name: string; ice: string | null;
  phone: string | null; city: string | null; active: boolean;
};
export type CustomerContactView = { id: string; name: string; jobTitle: string | null; phone: string | null; email: string | null };
export type CustomerDetail = CustomerRow & {
  tradeName: string | null; ifNumber: string | null; rcNumber: string | null; rcCity: string | null; email: string | null;
  billingAddress: string | null; billingCity: string | null; deliveryAddress: string | null; deliveryCity: string | null;
  paymentTermDays: number; term: TermView; periodicBilling: boolean; isPublicEntity: boolean; creditLimitMad: string | null; salesRepId: string | null; salesRepName: string | null;
  categoryId: string | null; categoryName: string | null;
  /** false when the assigned sales rep has since been disabled (kept on the customer until changed). */
  salesRepActive: boolean;
  notes: string | null; contacts: CustomerContactView[];
};


// membership is also readable by user_id (RLS): always filter on the tenant explicitly.
async function assertOwnSalesRep(tx: Tx, tenantId: string, salesRepId?: string) {
  if (!salesRepId) return;
  const m = await tx.membership.findFirst({ where: { id: salesRepId, tenantId, status: "ACTIVE" }, select: { id: true } });
  if (!m) throw new ActionError("NOT_FOUND", "errors.notFound", { salesRepId: ["errors.notFound"] });
}

async function assertIceFree(tx: Tx, ice: string | undefined, exceptId?: string) {
  if (!ice) return;
  const other = await tx.customer.findFirst({ where: { ice, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (other) throw new ActionError("CONFLICT", "errors.ice_taken", { ice: ["errors.ice_taken"] });
}

/** Next CLI-000001 code. Caller holds the tenant row lock, so concurrent creations queue. */
async function nextCustomerCode(tx: Tx): Promise<string> {
  const rows = await tx.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(substring(code FROM 5)::int) AS max FROM customer WHERE code ~ '^CLI-[0-9]{6,9}$'`;
  return `CLI-${String((rows[0]?.max ?? 0) + 1).padStart(6, "0")}`;
}

function uniqueConflict(e: unknown): never {
  const msg = String((e as Error)?.message ?? "") + JSON.stringify((e as { meta?: unknown })?.meta ?? {});
  if (/ice/.test(msg)) throw new ActionError("CONFLICT", "errors.ice_taken", { ice: ["errors.ice_taken"] });
  throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
}

const data = (i: Omit<CreateInput, "code"> | Omit<UpdateInput, "id">) => ({
  kind: i.kind, name: i.name, tradeName: i.tradeName ?? null, ice: i.ice ?? null, ifNumber: i.ifNumber ?? null,
  rcNumber: i.rcNumber ?? null, rcCity: i.rcNumber ? (i.rcCity ?? null) : null, phone: i.phone ?? null, email: i.email ?? null,
  billingAddress: i.billingAddress ?? null, billingCity: i.billingCity ?? null,
  deliveryAddress: i.deliveryAddress ?? null, deliveryCity: i.deliveryCity ?? null,
  creditLimitMad: i.creditLimitMad ?? null, salesRepId: i.salesRepId ?? null, notes: i.notes ?? null,
  periodicBilling: i.periodicBilling, isPublicEntity: i.isPublicEntity,
  ...(i.categoryId !== undefined ? { categoryId: i.categoryId } : {}),
});

async function assertCategory(tx: Tx, ctx: RequestContext, categoryId: string | null | undefined, before: string | null) {
  if (categoryId === undefined || categoryId === before) return;
  if (!can(ctx.permissions, "catalog.prices.update")) throw new ActionError("FORBIDDEN", "errors.forbidden", { categoryId: ["errors.forbidden"] });
  if (categoryId && !(await tx.customerCategory.count({ where: { id: categoryId } }))) throw new ActionError("NOT_FOUND", "errors.notFound", { categoryId: ["errors.notFound"] });
}

const rowSelect = { id: true, code: true, kind: true, name: true, ice: true, phone: true, billingCity: true, active: true } as const;

export const listCustomersSpec: ActionSpec<z.output<typeof listInput>, { rows: CustomerRow[]; total: number; pageSize: number }> = {
  permission: "crm.customers.view",
  module: "crm",
  input: listInput as unknown as z.ZodType<z.output<typeof listInput>>,
  handler: async ({ input, tx }) => {
    const like = input.q ? escapeLike(input.q) : undefined;
    const where = {
      ...(input.status === "all" ? {} : { active: input.status === "active" }),
      ...(like
        ? { OR: (["code", "name", "tradeName", "ice", "phone"] as const).map((f) => ({ [f]: { contains: like, mode: "insensitive" as const } })) }
        : {}),
    };
    const total = await tx.customer.count({ where });
    const rows = await tx.customer.findMany({
      where, orderBy: [{ name: "asc" }, { code: "asc" }], select: rowSelect,
      skip: (input.page - 1) * CUSTOMERS_PAGE_SIZE, take: CUSTOMERS_PAGE_SIZE,
    });
    return { rows: rows.map(({ billingCity, ...r }) => ({ ...r, city: billingCity })), total, pageSize: CUSTOMERS_PAGE_SIZE };
  },
};

export const getCustomerSpec: ActionSpec<z.infer<typeof idSchema>, CustomerDetail> = {
  permission: "crm.customers.view",
  module: "crm",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const c = await tx.customer.findUnique({
      where: { id: input.id },
      include: {
        contacts: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, jobTitle: true, phone: true, email: true } },
        salesRep: { select: { status: true, user: { select: { name: true } } } },
        category: { select: { name: true } },
      },
    });
    if (!c) throw new ActionError("NOT_FOUND", "errors.notFound");
    return {
      id: c.id, code: c.code, kind: c.kind, name: c.name, ice: c.ice, phone: c.phone, city: c.billingCity, active: c.active,
      tradeName: c.tradeName, ifNumber: c.ifNumber, rcNumber: c.rcNumber, rcCity: c.rcCity, email: c.email,
      billingAddress: c.billingAddress, billingCity: c.billingCity, deliveryAddress: c.deliveryAddress, deliveryCity: c.deliveryCity,
      paymentTermDays: c.paymentTermDays, term: await termView(tx, ctx.tenantId, c), periodicBilling: c.periodicBilling, isPublicEntity: c.isPublicEntity, creditLimitMad: c.creditLimitMad?.toFixed(2) ?? null,
      salesRepId: c.salesRepId, salesRepName: c.salesRep?.user.name ?? null, salesRepActive: c.salesRep?.status === "ACTIVE",
      categoryId: c.categoryId, categoryName: c.category?.name ?? null,
      notes: c.notes, contacts: c.contacts,
    };
  },
};

export const listSalesRepOptionsSpec: ActionSpec<Record<string, never>, { id: string; name: string }[]> = {
  permission: "crm.customers.view",
  module: "crm",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ ctx, tx }) => {
    const rows = await tx.membership.findMany({
      where: { tenantId: ctx.tenantId, status: "ACTIVE" },
      select: { id: true, user: { select: { name: true, email: true } } },
    });
    return rows
      .map((m) => ({ id: m.id, name: m.user.name || m.user.email }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  },
};

export const createCustomerSpec: ActionSpec<CreateInput, { id: string; code: string }> = {
  permission: "crm.customers.create",
  module: "crm",
  input: createInput as unknown as z.ZodType<CreateInput>,
  handler: async ({ ctx, input, tx }) => {
    await assertOwnSalesRep(tx, ctx.tenantId, input.salesRepId);
    await assertCategory(tx, ctx, input.categoryId, null);
    // Serialises creations per tenant: generated codes and duplicate checks cannot race.
    await tx.$queryRaw`SELECT id FROM tenant WHERE id = ${ctx.tenantId}::uuid FOR UPDATE`;
    await assertIceFree(tx, input.ice);
    const code = input.code ?? (await nextCustomerCode(tx));
    if (await tx.customer.findFirst({ where: { code }, select: { id: true } })) {
      throw new ActionError("CONFLICT", "errors.code_taken", { code: ["errors.code_taken"] });
    }
    try {
      const { code: _c, ...rest } = input;
      void _c;
      const id = randomUUID();
      const term = await resolvePaymentTerm(tx, ctx, { entityType: "CUSTOMER", entityId: id, input });
      const c = await tx.customer.create({ data: { id, tenantId: ctx.tenantId, code, ...data(rest), ...term } });
      await recordAudit(tx, ctx, { action: "customer.create", entity: "customer", entityId: c.id, after: c });
      return { id: c.id, code: c.code };
    } catch (e) {
      if (isUniqueViolation(e)) uniqueConflict(e);
      throw e;
    }
  },
};

export const updateCustomerSpec: ActionSpec<UpdateInput, { id: string }> = {
  permission: "crm.customers.update",
  module: "crm",
  input: updateInput as unknown as z.ZodType<UpdateInput>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.customer.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    // Keeping a sales rep disabled since is allowed; only a newly chosen one must be an active member.
    if (input.salesRepId !== (before.salesRepId ?? undefined)) await assertOwnSalesRep(tx, ctx.tenantId, input.salesRepId);
    await assertCategory(tx, ctx, input.categoryId, before.categoryId);
    await assertIceFree(tx, input.ice, input.id);
    try {
      const { id, ...rest } = input;
      const term = await resolvePaymentTerm(tx, ctx, { entityType: "CUSTOMER", entityId: id, input, before });
      const after = await tx.customer.update({ where: { id }, data: { ...data(rest), ...term } });
      await recordAudit(tx, ctx, { action: "customer.update", entity: "customer", entityId: id, before, after });
      return { id };
    } catch (e) {
      if (isUniqueViolation(e)) uniqueConflict(e);
      throw e;
    }
  },
};

const setActive = (active: boolean, action: string): ActionSpec<z.infer<typeof idSchema>, { id: string }> => ({
  permission: "crm.customers.delete",
  module: "crm",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.customer.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.customer.update({ where: { id: input.id }, data: { active } });
    await recordAudit(tx, ctx, { action, entity: "customer", entityId: input.id, before, after });
    return { id: input.id };
  },
});

export const archiveCustomerSpec = setActive(false, "customer.archive");
export const restoreCustomerSpec = setActive(true, "customer.restore");

const contactData = (i: z.output<typeof updateContactInput> | z.output<typeof addContactInput>) => ({
  name: i.name, jobTitle: i.jobTitle ?? null, phone: i.phone ?? null, email: i.email ?? null,
});

export const addContactSpec: ActionSpec<z.output<typeof addContactInput>, { id: string }> = {
  permission: "crm.customers.update",
  module: "crm",
  input: addContactInput as unknown as z.ZodType<z.output<typeof addContactInput>>,
  handler: async ({ ctx, input, tx }) => {
    // Foreign keys bypass RLS: re-read the customer through RLS before linking.
    if (!(await tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true } }))) {
      throw new ActionError("NOT_FOUND", "errors.notFound");
    }
    const c = await tx.customerContact.create({ data: { tenantId: ctx.tenantId, customerId: input.customerId, ...contactData(input) } });
    await recordAudit(tx, ctx, { action: "customer.contact_add", entity: "customer", entityId: input.customerId, after: c });
    return { id: c.id };
  },
};

export const updateContactSpec: ActionSpec<z.output<typeof updateContactInput>, { id: string }> = {
  permission: "crm.customers.update",
  module: "crm",
  input: updateContactInput as unknown as z.ZodType<z.output<typeof updateContactInput>>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.customerContact.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.customerContact.update({ where: { id: input.id }, data: contactData(input) });
    await recordAudit(tx, ctx, { action: "customer.contact_update", entity: "customer", entityId: before.customerId, before, after });
    return { id: input.id };
  },
};

export const removeContactSpec: ActionSpec<z.infer<typeof idSchema>, { id: string }> = {
  permission: "crm.customers.update",
  module: "crm",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.customerContact.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    await tx.customerContact.delete({ where: { id: input.id } });
    await recordAudit(tx, ctx, { action: "customer.contact_remove", entity: "customer", entityId: before.customerId, before });
    return { id: input.id };
  },
};

/** Verification of a scanned payment-term convention (over 60 days): validated, it applies; rejected, 60 days apply. */
export const decideCustomerTermSpec: ActionSpec<z.output<typeof decideInput>, { id: string }> = {
  permission: "crm.customers.validate",
  module: "crm",
  input: decideInput,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.customer.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.customer.update({ where: { id: input.id }, data: decision(before, input.verdict, ctx) });
    await recordAudit(tx, ctx, { action: `customer.payment_term.${input.verdict.toLowerCase()}`, entity: "customer", entityId: input.id, before, after });
    return { id: input.id };
  },
};
