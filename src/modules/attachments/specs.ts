import { z } from "zod";
import type { ActionSpec } from "@/platform/actions/define-action";
import { ActionError } from "@/platform/actions/errors";
import { recordAudit } from "@/platform/audit/audit";
import type { Tx } from "@/platform/db/tenant";
import type { Permission } from "@/platform/permissions/catalog";
import type { ModuleKey } from "@/platform/tenancy/modules";
import { SALES_DOC_CONFIG, SALES_DOC_TYPES, type SalesDocType } from "@/modules/sales/documents/types";
import { PURCHASE_DOC_CONFIG, PURCHASE_DOC_TYPES, type PurchaseDocType } from "@/modules/purchases/documents/types";
import { saveAttachment, type AttachmentEntityType } from "./files";

type Target = { entityType: AttachmentEntityType; view: Permission; edit: Permission; module: ModuleKey; exists: (tx: Tx, id: string) => Promise<boolean> };
const found = (r: unknown) => r !== null;

const salesTargets = Object.fromEntries(SALES_DOC_TYPES.map((t: SalesDocType) => [`sales-${t}`, {
  entityType: "SALES_DOCUMENT", module: "sales",
  view: `${SALES_DOC_CONFIG[t].resource}.view` as Permission, edit: `${SALES_DOC_CONFIG[t].resource}.update` as Permission,
  exists: async (tx: Tx, id: string) => found(await tx.salesDocument.findFirst({ where: { id, type: t }, select: { id: true } })),
} satisfies Target]));
const purchaseTargets = Object.fromEntries(PURCHASE_DOC_TYPES.map((t: PurchaseDocType) => [`purchase-${t}`, {
  entityType: "PURCHASE_DOCUMENT", module: "purchases",
  view: `${PURCHASE_DOC_CONFIG[t].resource}.view` as Permission, edit: `${PURCHASE_DOC_CONFIG[t].resource}.update` as Permission,
  exists: async (tx: Tx, id: string) => found(await tx.purchaseDocument.findFirst({ where: { id, type: t }, select: { id: true } })),
} satisfies Target]));

/**
 * Objects that take attachments, with the rights of the object itself: its "view" right to list and download,
 * its "update" right (or "create" when the object is never edited) to attach and remove.
 */
export const ATTACHMENT_TARGETS: Record<string, Target> = {
  customer: { entityType: "CUSTOMER", module: "crm", view: "crm.customers.view", edit: "crm.customers.update", exists: async (tx, id) => found(await tx.customer.findUnique({ where: { id }, select: { id: true } })) },
  supplier: { entityType: "SUPPLIER", module: "purchases", view: "purchases.suppliers.view", edit: "purchases.suppliers.update", exists: async (tx, id) => found(await tx.supplier.findUnique({ where: { id }, select: { id: true } })) },
  product: { entityType: "PRODUCT", module: "catalog", view: "catalog.products.view", edit: "catalog.products.update", exists: async (tx, id) => found(await tx.product.findUnique({ where: { id }, select: { id: true } })) },
  ...salesTargets,
  ...purchaseTargets,
  payment: { entityType: "PAYMENT", module: "sales", view: "sales.payments.view", edit: "sales.payments.create", exists: async (tx, id) => found(await tx.payment.findUnique({ where: { id }, select: { id: true } })) },
  "supplier-payment": { entityType: "SUPPLIER_PAYMENT", module: "purchases", view: "purchases.payments.view", edit: "purchases.payments.create", exists: async (tx, id) => found(await tx.supplierPayment.findUnique({ where: { id }, select: { id: true } })) },
  expense: { entityType: "EXPENSE", module: "expenses", view: "expenses.expenses.view", edit: "expenses.expenses.create", exists: async (tx, id) => found(await tx.expense.findUnique({ where: { id }, select: { id: true } })) },
  "journal-entry": { entityType: "JOURNAL_ENTRY", module: "accounting", view: "accounting.entries.view", edit: "accounting.entries.create", exists: async (tx, id) => found(await tx.journalEntry.findUnique({ where: { id }, select: { id: true } })) },
  "stock-transfer": { entityType: "STOCK_TRANSFER", module: "inventory", view: "inventory.transfers.view", edit: "inventory.transfers.create", exists: async (tx, id) => found(await tx.stockTransfer.findUnique({ where: { id }, select: { id: true } })) },
};
export type AttachmentTargetKey = keyof typeof ATTACHMENT_TARGETS;

export type AttachmentRow = { id: string; fileName: string; mimeType: string; sizeBytes: number; createdAt: Date; author: string | null };

async function authorNames(tx: Tx, tenantId: string, ids: string[]) {
  const rows = ids.length ? await tx.membership.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, user: { select: { name: true, email: true } } } }) : [];
  return new Map(rows.map((m) => [m.id, m.user.name || m.user.email]));
}

const entityInput = z.object({ entityId: z.uuid() });
const uploadInput = z.object({ entityId: z.uuid(), file: z.instanceof(File, { message: "errors.required" }) });
const idInput = z.object({ id: z.uuid() });

function specsFor(key: string, t: Target) {
  const target = async (tx: Tx, entityId: string) => {
    if (!(await t.exists(tx, entityId))) throw new ActionError("NOT_FOUND", "errors.notFound");
  };
  const own = async (tx: Tx, id: string) => {
    const a = await tx.attachment.findUnique({ where: { id }, select: { id: true, entityType: true, entityId: true, fileName: true } });
    if (!a || a.entityType !== t.entityType || !(await t.exists(tx, a.entityId))) throw new ActionError("NOT_FOUND", "errors.notFound");
    return a;
  };
  const list: ActionSpec<z.output<typeof entityInput>, AttachmentRow[]> = {
    permission: t.view, module: t.module, input: entityInput,
    handler: async ({ ctx, input, tx }) => {
      await target(tx, input.entityId);
      const rows = await tx.attachment.findMany({
        where: { entityType: t.entityType, entityId: input.entityId }, orderBy: { createdAt: "asc" },
        select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true, createdBy: true },
      });
      const names = await authorNames(tx, ctx.tenantId, [...new Set(rows.map((r) => r.createdBy).filter((x): x is string => Boolean(x)))]);
      return rows.map(({ createdBy, ...r }) => ({ ...r, author: createdBy ? names.get(createdBy) ?? null : null }));
    },
  };
  const upload: ActionSpec<z.output<typeof uploadInput>, { id: string }> = {
    permission: t.edit, module: t.module, input: uploadInput,
    handler: async ({ ctx, input, tx }) => {
      await target(tx, input.entityId);
      const a = await saveAttachment(tx, ctx, { entityType: t.entityType, entityId: input.entityId, file: input.file });
      await recordAudit(tx, ctx, { action: "attachment.create", entity: "attachment", entityId: a.id, after: { target: key, entityId: input.entityId, ...a } });
      return { id: a.id };
    },
  };
  const remove: ActionSpec<z.output<typeof idInput>, { id: string }> = {
    permission: t.edit, module: t.module, input: idInput,
    handler: async ({ ctx, input, tx }) => {
      const a = await own(tx, input.id);
      // A convention scanned for a payment term over 60 days stays as long as the record relies on it.
      const used = (await tx.customer.count({ where: { paymentTermAttachmentId: a.id } })) + (await tx.supplier.count({ where: { paymentTermAttachmentId: a.id } }));
      if (used) throw new ActionError("CONFLICT", "errors.attachment_in_use");
      await tx.attachment.delete({ where: { id: a.id } });
      await recordAudit(tx, ctx, { action: "attachment.delete", entity: "attachment", entityId: a.id, before: { target: key, ...a } });
      return { id: a.id };
    },
  };
  const content: ActionSpec<z.output<typeof idInput>, { fileName: string; mimeType: string; content: Uint8Array }> = {
    permission: t.view, module: t.module, input: idInput,
    handler: async ({ tx, input }) => {
      await own(tx, input.id);
      const a = await tx.attachment.findUniqueOrThrow({ where: { id: input.id }, select: { fileName: true, mimeType: true, content: true } });
      return { fileName: a.fileName, mimeType: a.mimeType, content: new Uint8Array(a.content) };
    },
  };
  return { list, upload, remove, content };
}

export const attachmentSpecs = Object.fromEntries(Object.entries(ATTACHMENT_TARGETS).map(([k, t]) => [k, specsFor(k, t)])) as Record<string, ReturnType<typeof specsFor>>;
export const isAttachmentTarget = (k: string): k is AttachmentTargetKey => Object.hasOwn(ATTACHMENT_TARGETS, k);
