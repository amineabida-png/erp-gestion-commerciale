import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import { isUniqueViolation } from "@/platform/db/errors";
import type { Tx } from "@/platform/db/tenant";
import { can } from "@/platform/permissions/can";
import { casablancaToday, getApplicableVatRates } from "@/platform/fiscal/rates";
import { madAmountSchema } from "@/lib/money";
import { escapeLike } from "@/lib/search";
import { idSchema } from "@/modules/settings/shared";
import { UNITS } from "../units";

export const PRODUCTS_PAGE_SIZE = 30;

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToUndefined, schema.optional());

const productFields = {
  kind: z.enum(["STOCK", "SERVICE"], { message: "errors.required" }),
  reference: z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z0-9._/-]{1,40}$/, { message: "errors.reference_format" })),
  name: z.string().trim().min(2, { message: "errors.required" }).max(200),
  description: opt(z.string().trim().max(2000)),
  barcode: opt(z.string().trim().regex(/^[0-9A-Za-z-]{4,64}$/, { message: "errors.barcode_format" })),
  categoryId: opt(z.uuid()),
  brand: opt(z.string().trim().max(120)),
  unit: z.enum(UNITS, { message: "errors.required" }),
  vatCode: z.string().trim().min(1, { message: "errors.vat_code_invalid" }).max(40),
  salePriceHt: madAmountSchema(12),
  /** undefined = not sent (kept as is); a role without catalog.costs.view must not send it. */
  purchasePriceHt: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), madAmountSchema(12).nullable().optional()),
  /** Wave C. undefined = not sent (kept as is; NONE at creation). Changed only while the product has no stock. */
  tracking: opt(z.enum(["NONE", "LOT", "SERIAL"])),
  /** Stock minimum, all warehouses together; empty = none. undefined = not sent (kept as is). */
  minStock: z.preprocess((v) => (typeof v === "string" ? (v.trim() === "" ? null : v.replace(",", ".").trim()) : v),
    z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, { message: "errors.quantity_format" }).nullable().optional()),
};

const createInput = z.object(productFields);
const updateInput = z.object({ id: z.uuid(), ...productFields });
type CreateInput = z.output<typeof createInput>;
type UpdateInput = z.output<typeof updateInput>;

const listInput = z.object({
  q: opt(z.string().trim().max(100)),
  categoryId: opt(z.uuid()),
  kind: opt(z.enum(["STOCK", "SERVICE"])),
  status: z.preprocess(blankToUndefined, z.enum(["active", "archived", "all"]).default("active")),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
});

export type ProductRow = {
  id: string; reference: string; name: string; kind: "STOCK" | "SERVICE"; categoryName: string | null;
  unit: string; vatCode: string; salePriceHt: string; active: boolean; purchasePriceHt?: string | null;
};
export type ProductDetail = ProductRow & {
  description: string | null; barcode: string | null; categoryId: string | null; brand: string | null;
  tracking: "NONE" | "LOT" | "SERIAL"; minStock: string | null;
};
export type VatOption = { code: string; label: Record<string, string>; ratePercent: string; status: string };

const canSeeCost = (permissions: ReadonlySet<string>) => can(permissions, "catalog.costs.view");

async function assertVatCode(tx: Tx, vatCode: string) {
  const rates = await getApplicableVatRates(tx, casablancaToday());
  if (!rates.some((r) => r.code === vatCode)) {
    throw new ActionError("VALIDATION", "errors.validation", { vatCode: ["errors.vat_code_invalid"] });
  }
}

// Foreign keys bypass RLS: re-read the category through RLS (and require it active) before linking.
async function assertCategory(tx: Tx, categoryId?: string) {
  if (!categoryId) return;
  const c = await tx.productCategory.findUnique({ where: { id: categoryId }, select: { active: true } });
  if (!c?.active) throw new ActionError("NOT_FOUND", "errors.notFound", { categoryId: ["errors.notFound"] });
}

async function assertUnique(tx: Tx, input: { reference: string; barcode?: string }, exceptId?: string) {
  const not = exceptId ? { id: { not: exceptId } } : {};
  if (await tx.product.findFirst({ where: { reference: input.reference, ...not }, select: { id: true } })) {
    throw new ActionError("CONFLICT", "errors.reference_taken", { reference: ["errors.reference_taken"] });
  }
  if (input.barcode && (await tx.product.findFirst({ where: { barcode: input.barcode, ...not }, select: { id: true } }))) {
    throw new ActionError("CONFLICT", "errors.barcode_taken", { barcode: ["errors.barcode_taken"] });
  }
}

function uniqueConflict(e: unknown): never {
  const msg = String((e as Error)?.message ?? "") + JSON.stringify((e as { meta?: unknown })?.meta ?? {});
  if (/barcode/.test(msg)) throw new ActionError("CONFLICT", "errors.barcode_taken", { barcode: ["errors.barcode_taken"] });
  throw new ActionError("CONFLICT", "errors.reference_taken", { reference: ["errors.reference_taken"] });
}

/** Tracking and minimum only make sense for a stocked product. */
const stockData = (i: { kind: "STOCK" | "SERVICE"; tracking?: "NONE" | "LOT" | "SERIAL"; minStock?: string | null }) =>
  i.kind === "SERVICE" ? { tracking: "NONE" as const, minStock: null } : { ...(i.tracking !== undefined ? { tracking: i.tracking } : {}), ...(i.minStock !== undefined ? { minStock: i.minStock } : {}) };

const baseData = (i: Omit<CreateInput, "purchasePriceHt" | "tracking" | "minStock">) => ({
  kind: i.kind, reference: i.reference, name: i.name, description: i.description ?? null, barcode: i.barcode ?? null,
  categoryId: i.categoryId ?? null, brand: i.brand ?? null, unit: i.unit, vatCode: i.vatCode, salePriceHt: i.salePriceHt,
});

const listSelect = {
  id: true, reference: true, name: true, kind: true, unit: true, vatCode: true, salePriceHt: true, purchasePriceHt: true, active: true,
  category: { select: { name: true } },
} as const;

type ListRow = { id: string; reference: string; name: string; kind: "STOCK" | "SERVICE"; unit: string; vatCode: string; salePriceHt: { toFixed(n: number): string }; purchasePriceHt: { toFixed(n: number): string } | null; active: boolean; category: { name: string } | null };

function toRow(p: ListRow, withCost: boolean): ProductRow {
  const row: ProductRow = {
    id: p.id, reference: p.reference, name: p.name, kind: p.kind, categoryName: p.category?.name ?? null,
    unit: p.unit, vatCode: p.vatCode, salePriceHt: p.salePriceHt.toFixed(2), active: p.active,
  };
  // The cost is left out of the object (not set to null) for roles that may not see it.
  if (withCost) row.purchasePriceHt = p.purchasePriceHt?.toFixed(2) ?? null;
  return row;
}

export const listProductsSpec: ActionSpec<z.output<typeof listInput>, { rows: ProductRow[]; total: number; pageSize: number }> = {
  permission: "catalog.products.view",
  module: "catalog",
  input: listInput as unknown as z.ZodType<z.output<typeof listInput>>,
  handler: async ({ ctx, input, tx }) => {
    const like = input.q ? escapeLike(input.q) : undefined;
    const where = {
      ...(input.status === "all" ? {} : { active: input.status === "active" }),
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
      ...(like
        ? { OR: (["reference", "name", "barcode", "brand"] as const).map((f) => ({ [f]: { contains: like, mode: "insensitive" as const } })) }
        : {}),
    };
    const total = await tx.product.count({ where });
    const rows = await tx.product.findMany({
      where, orderBy: [{ name: "asc" }, { reference: "asc" }], select: listSelect,
      skip: (input.page - 1) * PRODUCTS_PAGE_SIZE, take: PRODUCTS_PAGE_SIZE,
    });
    const withCost = canSeeCost(ctx.permissions);
    return { rows: rows.map((r) => toRow(r, withCost)), total, pageSize: PRODUCTS_PAGE_SIZE };
  },
};

export const getProductSpec: ActionSpec<z.infer<typeof idSchema>, ProductDetail> = {
  permission: "catalog.products.view",
  module: "catalog",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const p = await tx.product.findUnique({ where: { id: input.id }, select: { ...listSelect, description: true, barcode: true, categoryId: true, brand: true, tracking: true, minStock: true } });
    if (!p) throw new ActionError("NOT_FOUND", "errors.notFound");
    return { ...toRow(p, canSeeCost(ctx.permissions)), description: p.description, barcode: p.barcode, categoryId: p.categoryId, brand: p.brand, tracking: p.tracking, minStock: p.minStock?.toFixed(3) ?? null };
  },
};

export const listVatOptionsSpec: ActionSpec<Record<string, never>, VatOption[]> = {
  permission: "catalog.products.view",
  module: "catalog",
  input: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  handler: async ({ tx }) =>
    (await getApplicableVatRates(tx, casablancaToday())).map((r) => ({ code: r.code, label: r.label, ratePercent: r.ratePercent, status: r.status })),
};

function assertCostAllowed(permissions: ReadonlySet<string>, purchasePriceHt: string | null | undefined) {
  if (purchasePriceHt !== undefined && !canSeeCost(permissions)) throw new ActionError("FORBIDDEN", "errors.forbidden");
}

export const createProductSpec: ActionSpec<CreateInput, { id: string }> = {
  permission: "catalog.products.create",
  module: "catalog",
  input: createInput as unknown as z.ZodType<CreateInput>,
  handler: async ({ ctx, input, tx }) => {
    assertCostAllowed(ctx.permissions, input.purchasePriceHt);
    await assertVatCode(tx, input.vatCode);
    await assertCategory(tx, input.categoryId);
    await assertUnique(tx, input);
    try {
      const p = await tx.product.create({ data: { tenantId: ctx.tenantId, ...baseData(input), ...stockData(input), purchasePriceHt: input.purchasePriceHt ?? null } });
      await recordAudit(tx, ctx, { action: "product.create", entity: "product", entityId: p.id, after: p });
      return { id: p.id };
    } catch (e) {
      if (isUniqueViolation(e)) uniqueConflict(e);
      throw e;
    }
  },
};

export const updateProductSpec: ActionSpec<UpdateInput, { id: string }> = {
  permission: "catalog.products.update",
  module: "catalog",
  input: updateInput as unknown as z.ZodType<UpdateInput>,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.product.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    assertCostAllowed(ctx.permissions, input.purchasePriceHt);
    // An unchanged code that was later retired stays allowed: only a new code must be in force today.
    if (input.vatCode !== before.vatCode) await assertVatCode(tx, input.vatCode);
    if (input.categoryId !== (before.categoryId ?? undefined)) await assertCategory(tx, input.categoryId);
    await assertUnique(tx, input, input.id);
    const nextTracking = input.kind === "SERVICE" ? "NONE" : input.tracking ?? before.tracking;
    if (nextTracking !== before.tracking) {
      // Lots must cover the whole stock: the tracking changes only while the product has no stock anywhere.
      const inStock = await tx.stockLevel.count({ where: { productId: input.id, quantity: { not: 0 } } });
      if (inStock > 0) throw new ActionError("CONFLICT", "errors.tracking_locked", { tracking: ["errors.tracking_locked"] });
    }
    try {
      const after = await tx.product.update({
        where: { id: input.id },
        data: { ...baseData(input), ...stockData(input), ...(input.purchasePriceHt !== undefined ? { purchasePriceHt: input.purchasePriceHt } : {}) },
      });
      await recordAudit(tx, ctx, { action: "product.update", entity: "product", entityId: input.id, before, after });
      return { id: input.id };
    } catch (e) {
      if (isUniqueViolation(e)) uniqueConflict(e);
      throw e;
    }
  },
};

const setActive = (active: boolean, action: string): ActionSpec<z.infer<typeof idSchema>, { id: string }> => ({
  permission: "catalog.products.delete",
  module: "catalog",
  input: idSchema,
  handler: async ({ ctx, input, tx }) => {
    const before = await tx.product.findUnique({ where: { id: input.id } });
    if (!before) throw new ActionError("NOT_FOUND", "errors.notFound");
    const after = await tx.product.update({ where: { id: input.id }, data: { active } });
    await recordAudit(tx, ctx, { action, entity: "product", entityId: input.id, before, after });
    return { id: input.id };
  },
});

export const archiveProductSpec = setActive(false, "product.archive");
export const restoreProductSpec = setActive(true, "product.restore");
