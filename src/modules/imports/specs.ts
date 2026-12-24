import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { RequestContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/tenant";
import { casablancaToday } from "@/platform/fiscal/rates";
import { getApplicableVatRates } from "@/platform/fiscal/rates";
import { can } from "@/platform/permissions/can";
import { assertModuleEnabled } from "@/platform/tenancy/modules";
import { parseCsv } from "@/lib/office/csv";
import { readXlsx, XlsxError } from "@/lib/office/xlsx";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { createSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { createProductSpec } from "@/modules/catalog/products/specs";
import { recordStockEntrySpec } from "@/modules/inventory/specs";
import { IMPORT_TARGETS, IMPORT_TYPES, mapValue, matchHeaders, norm, type ImportType } from "./columns";

// Import (wave D). The file is read, every row goes through the same checks as the form (same create function, in the
// same transaction, each row behind a savepoint). Preview: everything is undone at the end. Import: saved only if no
// row is in error; otherwise nothing is saved. Never more than MAX_ROWS rows.

export const MAX_ROWS = 2000;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export type ImportIssue = { row: number; field: string | null; messageKey: string };
export type ImportReport = { type: ImportType; total: number; valid: number; issues: ImportIssue[]; unknownHeaders: string[]; imported: number };

const SPECS = { customers: createCustomerSpec, suppliers: createSupplierSpec, products: createProductSpec, stock: recordStockEntrySpec } as const;

const input = z.object({
  type: z.enum(IMPORT_TYPES, { message: "errors.required" }),
  file: z.instanceof(File, { message: "errors.import_file_required" }).refine((f) => f.size > 0, { message: "errors.import_file_required" })
    .refine((f) => f.size <= MAX_FILE_BYTES, { message: "errors.import_file_too_large" }),
});
type Input = z.output<typeof input>;

async function readRows(file: File): Promise<string[][]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  try {
    if (isZip) return readXlsx(bytes, MAX_ROWS);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return parseCsv(text, MAX_ROWS);
  } catch (e) {
    if (e instanceof XlsxError && e.code === "too_many_rows") throw new ActionError("VALIDATION", "errors.import_too_many_rows", { file: ["errors.import_too_many_rows"] });
    if (e instanceof Error && e.message === "too_many_rows") throw new ActionError("VALIDATION", "errors.import_too_many_rows", { file: ["errors.import_too_many_rows"] });
    throw new ActionError("VALIDATION", "errors.import_unreadable", { file: ["errors.import_unreadable"] });
  }
}

/** Lookups by readable value (family name, product reference, warehouse code, VAT rate) for the whole import. */
async function lookups(tx: Tx, type: ImportType) {
  if (type === "products") {
    const cats = await tx.productCategory.findMany({ select: { id: true, name: true } });
    const vat = await getApplicableVatRates(tx, casablancaToday());
    return {
      category: new Map(cats.map((c) => [norm(c.name), c.id])),
      vat: (v: string) => {
        const code = vat.find((r) => r.code.toUpperCase() === v.toUpperCase());
        if (code) return code.code;
        const num = v.replace("%", "").replace(",", ".").trim();
        if (/^\d+(\.\d+)?$/.test(num)) return vat.find((r) => Number(r.ratePercent) === Number(num) && r.code.startsWith("VAT_"))?.code ?? v;
        return v;
      },
    };
  }
  if (type === "stock") {
    const prods = await tx.product.findMany({ select: { id: true, reference: true } });
    const whs = await tx.warehouse.findMany({ select: { id: true, code: true } });
    return { product: new Map(prods.map((p) => [p.reference.toUpperCase(), p.id])), warehouse: new Map(whs.map((w) => [w.code.toUpperCase(), w.id])) };
  }
  return {};
}

async function run(tx: Tx, ctx: RequestContext, { type, file }: Input, commit: boolean): Promise<ImportReport> {
  const target = IMPORT_TARGETS[type];
  if (!can(ctx.permissions, target.permission)) throw new ActionError("FORBIDDEN", "errors.forbidden");
  await assertModuleEnabled(tx, target.module);
  const rows = await readRows(file);
  if (rows.length < 2) throw new ActionError("VALIDATION", "errors.import_empty", { file: ["errors.import_empty"] });
  const { index, unknown, missing } = matchHeaders(type, rows[0]);
  if (missing.length) throw new ActionError("VALIDATION", "errors.import_missing_columns", { file: [`errors.import_missing_columns`], columns: missing });
  const spec = SPECS[type] as unknown as ActionSpec<Record<string, unknown>, unknown>;
  const look = await lookups(tx, type);
  const issues: ImportIssue[] = [];
  let valid = 0;
  await tx.$executeRawUnsafe("SAVEPOINT import_all");
  for (let i = 1; i < rows.length; i++) {
    const rowNo = i + 1; // spreadsheet row number (header = 1)
    const raw: Record<string, unknown> = {};
    for (const [field, col] of index) raw[field] = mapValue(field, rows[i][col] ?? "");
    const rowIssues: ImportIssue[] = [];
    if (type === "products") {
      const l = look as Awaited<ReturnType<typeof lookups>> & { category: Map<string, string>; vat: (v: string) => string };
      if (raw.category) {
        const id = l.category.get(norm(String(raw.category)));
        if (id) raw.categoryId = id; else rowIssues.push({ row: rowNo, field: "category", messageKey: "errors.import_category_unknown" });
      }
      delete raw.category;
      if (raw.vatCode) raw.vatCode = l.vat(String(raw.vatCode));
      if (raw.purchasePriceHt === "" || !can(ctx.permissions, "catalog.costs.view")) delete raw.purchasePriceHt;
      if (raw.minStock === "") delete raw.minStock;
    }
    if (type === "stock") {
      const l = look as { product: Map<string, string>; warehouse: Map<string, string> };
      raw.kind = "OPENING";
      const pid = l.product.get(String(raw.product ?? "").toUpperCase());
      if (pid) raw.productId = pid; else rowIssues.push({ row: rowNo, field: "product", messageKey: "errors.import_product_unknown" });
      delete raw.product;
      if (raw.warehouse) {
        const wid = l.warehouse.get(String(raw.warehouse).toUpperCase());
        if (wid) raw.warehouseId = wid; else rowIssues.push({ row: rowNo, field: "warehouse", messageKey: "errors.import_warehouse_unknown" });
      }
      delete raw.warehouse;
    }
    const parsed = spec.input.safeParse(raw);
    if (!parsed.success) {
      for (const [field, msgs] of Object.entries(z.flattenError(parsed.error).fieldErrors as Record<string, string[]>)) {
        rowIssues.push({ row: rowNo, field: field === "categoryId" ? "category" : field === "productId" ? "product" : field, messageKey: msgs[0] ?? "errors.invalid" });
      }
    }
    if (rowIssues.length || !parsed.success) { issues.push(...dedupe(rowIssues)); continue; }
    await tx.$executeRawUnsafe("SAVEPOINT import_row");
    try {
      await spec.handler({ ctx, input: parsed.data, tx });
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT import_row");
      valid++;
    } catch (e) {
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT import_row");
      if (!(e instanceof ActionError)) throw e;
      const fe = Object.entries(e.fieldErrors ?? {});
      if (fe.length) for (const [field, msgs] of fe) issues.push({ row: rowNo, field, messageKey: msgs[0] ?? e.messageKey });
      else issues.push({ row: rowNo, field: null, messageKey: e.messageKey });
    }
  }
  const save = commit && issues.length === 0 && valid > 0;
  if (!save) await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT import_all");
  else await recordAudit(tx, ctx, { action: "data.import", entity: type, after: { rows: valid, file: file.name.slice(0, 200) } });
  return { type, total: rows.length - 1, valid, issues: issues.slice(0, 500), unknownHeaders: unknown, imported: save ? valid : 0 };
}

const dedupe = (xs: ImportIssue[]) => xs.filter((x, i) => xs.findIndex((y) => y.field === x.field) === i);

/** Dry run: every row checked as if saved, then everything undone. */
export const previewImportSpec: ActionSpec<Input, ImportReport> = {
  permission: "data.imports.create", input: input as unknown as z.ZodType<Input>,
  handler: ({ ctx, input: i, tx }) => run(tx, ctx, i, false),
};

/** Saves all rows in one transaction, or none if one row is in error. */
export const importDataSpec: ActionSpec<Input, ImportReport> = {
  permission: "data.imports.create", input: input as unknown as z.ZodType<Input>,
  handler: ({ ctx, input: i, tx }) => run(tx, ctx, i, true),
};
