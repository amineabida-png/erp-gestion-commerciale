import type { DocType } from "@/platform/sequences/format";

export const PURCHASE_DOC_TYPES = ["REQUEST", "ORDER", "RECEIPT", "INVOICE", "CREDIT_NOTE"] as const;
export type PurchaseDocType = (typeof PURCHASE_DOC_TYPES)[number];

/** Permission resource, URL segment, numbering sequence and accounting source type of each purchase document. */
export const PURCHASE_DOC_CONFIG = {
  REQUEST: { resource: "purchases.requests", slug: "requests", sequence: "PURCHASE_REQUEST", cancellable: true },
  ORDER: { resource: "purchases.orders", slug: "orders", sequence: "PURCHASE_ORDER", cancellable: true },
  RECEIPT: { resource: "purchases.receipts", slug: "receipts", sequence: "PURCHASE_RECEIPT", cancellable: true },
  INVOICE: { resource: "purchases.invoices", slug: "invoices", sequence: "PURCHASE_INVOICE", cancellable: false },
  CREDIT_NOTE: { resource: "purchases.credit_notes", slug: "credit-notes", sequence: "PURCHASE_CREDIT_NOTE", cancellable: false },
} as const satisfies Record<PurchaseDocType, { resource: string; slug: string; sequence: DocType; cancellable: boolean }>;

/** Supplier invoices and credit notes carry the supplier's own number and generate the purchase entry. */
export const SUPPLIER_DOCS: readonly PurchaseDocType[] = ["INVOICE", "CREDIT_NOTE"];

export function purchaseTypeFromSlug(slug: string): PurchaseDocType | null {
  return PURCHASE_DOC_TYPES.find((t) => PURCHASE_DOC_CONFIG[t].slug === slug) ?? null;
}
