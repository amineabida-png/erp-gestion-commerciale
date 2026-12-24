export type DocType =
  | "QUOTE" | "SALES_ORDER" | "DELIVERY" | "INVOICE" | "DOWN_PAYMENT"
  | "CREDIT_NOTE" | "TICKET" | "PAYMENT_RECEIPT"
  | "PURCHASE_REQUEST" | "PURCHASE_ORDER" | "PURCHASE_RECEIPT" | "PURCHASE_INVOICE" | "PURCHASE_CREDIT_NOTE"
  | "SUPPLIER_PAYMENT" | "EXPENSE" | "STOCK_TRANSFER";

export const DOC_TYPES: readonly DocType[] = [
  "QUOTE", "SALES_ORDER", "DELIVERY", "INVOICE", "DOWN_PAYMENT", "CREDIT_NOTE", "TICKET", "PAYMENT_RECEIPT",
  "PURCHASE_REQUEST", "PURCHASE_ORDER", "PURCHASE_RECEIPT", "PURCHASE_INVOICE", "PURCHASE_CREDIT_NOTE", "SUPPLIER_PAYMENT", "EXPENSE",
  "STOCK_TRANSFER",
];

export const DEFAULT_SEQUENCE_FORMATS: Record<DocType, string> = {
  QUOTE: "DV-{YYYY}-{SEQ:5}",
  SALES_ORDER: "BC-{YYYY}-{SEQ:5}",
  DELIVERY: "BL-{YYYY}-{SEQ:5}",
  INVOICE: "FA-{YYYY}-{SEQ:5}",
  DOWN_PAYMENT: "FAC-{YYYY}-{SEQ:5}",
  CREDIT_NOTE: "AV-{YYYY}-{SEQ:5}",
  TICKET: "TK-{YYYY}-{SEQ:6}",
  PAYMENT_RECEIPT: "RG-{YYYY}-{SEQ:5}",
  // Purchases and expenses (wave A); the migration gives existing fiscal years the same formats.
  PURCHASE_REQUEST: "DP-{YYYY}-{SEQ:5}",
  PURCHASE_ORDER: "CF-{YYYY}-{SEQ:5}",
  PURCHASE_RECEIPT: "BR-{YYYY}-{SEQ:5}",
  PURCHASE_INVOICE: "FF-{YYYY}-{SEQ:5}",
  PURCHASE_CREDIT_NOTE: "AF-{YYYY}-{SEQ:5}",
  SUPPLIER_PAYMENT: "RF-{YYYY}-{SEQ:5}",
  EXPENSE: "DE-{YYYY}-{SEQ:5}",
  // Transferts entre entrepôts (vague C) ; la migration ajoute la séquence aux exercices existants.
  STOCK_TRANSFER: "TR-{YYYY}-{SEQ:5}",
};

const SEQ_TOKEN = /\{SEQ(?::(\d{1,2}))?\}/;

export function validateFormat(format: string): boolean {
  return SEQ_TOKEN.test(format) && format.length <= 40;
}

function datePartsInCasablanca(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { year: get("year"), month: get("month") };
}

export function formatNumber(format: string, v: { seq: number; date: Date; branchCode?: string }): string {
  const { year, month } = datePartsInCasablanca(v.date);
  return format
    .replaceAll("{YYYY}", year)
    .replaceAll("{YY}", year.slice(-2))
    .replaceAll("{MM}", month)
    .replaceAll("{BRANCH}", v.branchCode ?? "")
    .replace(SEQ_TOKEN, (_m, pad: string | undefined) => String(v.seq).padStart(Number(pad ?? 1), "0"));
}
