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

/** Modes offered on new documents. Owner's decision (24/12/2026): no card until a CMI contract is signed; documents
 *  saved earlier with CARTE or ESPECES_CARTE keep their mode and still display it. */
export const PAYMENT_MODES = ["ESPECES", "CHEQUE", "EFFET", "VIREMENT"] as const;
/**
 * Cash modes are offered only up to 5 000 DH TTC: above it a professional customer loses the deduction of the expense
 * (CGI art. 11-II: 5 000 DH per day and per supplier) and of its VAT (art. 106-II). Owner's choice: applied to every customer.
 */
export const CASH_MODE_LIMIT_TTC = 5000;
export const CASH_MODES: readonly string[] = ["ESPECES", "ESPECES_CARTE"];
export const cashModeAllowed = (totalTtc: number | string) => Number(totalTtc) <= CASH_MODE_LIMIT_TTC;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export function salesTypeFromSlug(slug: string): SalesDocType | null {
  return SALES_DOC_TYPES.find((t) => SALES_DOC_CONFIG[t].slug === slug) ?? null;
}

export const MAX_LINES = 200;
