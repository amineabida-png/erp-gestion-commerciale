import type { RequestContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/tenant";
import { ActionError } from "@/platform/actions/errors";

export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_ENTITY_TYPES = [
  "CUSTOMER", "SUPPLIER", "PRODUCT", "SALES_DOCUMENT", "PURCHASE_DOCUMENT", "PAYMENT", "SUPPLIER_PAYMENT", "EXPENSE", "JOURNAL_ENTRY", "STOCK_TRANSFER",
] as const;
export type AttachmentEntityType = (typeof ATTACHMENT_ENTITY_TYPES)[number];

const MAGIC = [
  { type: "application/pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { type: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
] as const;
export type AttachmentMime = (typeof MAGIC)[number]["type"];

/** Real type from the first bytes: the browser-supplied type and the file extension are not trusted. */
export function sniffAttachmentType(bytes: Uint8Array): AttachmentMime | null {
  return MAGIC.find((m) => m.bytes.every((b, i) => bytes[i] === b))?.type ?? null;
}

/** Keeps a readable, harmless file name (no path, no control characters). */
export function cleanFileName(name: string, mime: AttachmentMime): string {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f"<>|*?:]/g, "").trim().slice(0, 180);
  const ext = mime === "application/pdf" ? ".pdf" : mime === "image/png" ? ".png" : ".jpg";
  const stem = base.replace(/\.[^.]*$/, "") || "piece-jointe";
  return `${stem}${ext}`;
}

/** Checks and stores a file for an object of the company (field name used for errors: `field`). */
export async function saveAttachment(tx: Tx, ctx: RequestContext, o: { entityType: AttachmentEntityType; entityId: string; file: File; field?: string }) {
  const field = o.field ?? "file";
  if (o.file.size <= 0) throw new ActionError("VALIDATION", "errors.validation", { [field]: ["errors.required"] });
  if (o.file.size > ATTACHMENT_MAX_BYTES) throw new ActionError("VALIDATION", "errors.validation", { [field]: ["errors.attachment_too_large"] });
  const bytes = new Uint8Array(await o.file.arrayBuffer());
  const mime = sniffAttachmentType(bytes);
  if (!mime) throw new ActionError("VALIDATION", "errors.validation", { [field]: ["errors.attachment_type"] });
  const a = await tx.attachment.create({
    data: {
      tenantId: ctx.tenantId, entityType: o.entityType, entityId: o.entityId, fileName: cleanFileName(o.file.name, mime), mimeType: mime,
      sizeBytes: bytes.length, content: Buffer.from(bytes), createdBy: ctx.membershipId,
    },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
  });
  return a;
}
