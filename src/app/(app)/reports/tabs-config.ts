import type { Permission } from "@/platform/permissions/catalog";

// Only routes that exist are listed (the navigation test checks every href against src/app).
export const REPORT_TABS: { key: string; href: string; permissions: Permission[] }[] = [
  { key: "sales", href: "/reports", permissions: ["reports.analytics.view", "sales.invoices.view"] },
  { key: "receivables", href: "/reports/receivables", permissions: ["reports.analytics.view", "sales.invoices.view", "sales.payments.view"] },
  { key: "payables", href: "/reports/payables", permissions: ["reports.analytics.view", "purchases.invoices.view", "purchases.payments.view"] },
];
