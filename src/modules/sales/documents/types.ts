import type { DocType } from "@/platform/sequences/format";

export const SALES_DOC_TYPES = ["QUOTE", "SALES_ORDER", "DELIVERY", "INVOICE", "CREDIT_NOTE"] as const;
export type SalesDocType = (typeof SALES_DOC_TYPES)[number];

/** Permission resource, URL segment and numbering sequence of each sales document type. */
export const SALES_DOC_CONFIG = {
  QUOTE: { resource: "sales.quotes", slug: "quotes", sequence: "QUOTE", cancellable: true },
  SALES_ORDER: { resource: "sales.orders", slug: "orders", sequence: "SALES_ORDER", cancellable: true },
  DELIVERY: { resource: "sales.deliveries", slug: "deliveries", sequence: "DELIVERY", cancellable: true },
  INVOICE: { resource: "sales.invoices", slug: "invoices", sequence: "INVOICE", cancellable: false },
  CREDIT_NOTE: { resource: "sales.credit_notes", slug: "credit-notes", sequence: "CREDIT_NOTE", cancellable: false },
} as const satisfies Record<SalesDocType, { resource: string; slug: string; sequence: DocType; cancellable: boolean }>;

export const PAYMENT_MODES = ["ESPECES", "CHEQUE", "EFFET", "VIREMENT", "CARTE", "ESPECES_CARTE"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export function salesTypeFromSlug(slug: string): SalesDocType | null {
  return SALES_DOC_TYPES.find((t) => SALES_DOC_CONFIG[t].slug === slug) ?? null;
}

export const MAX_LINES = 200;
