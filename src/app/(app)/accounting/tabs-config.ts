import type { Permission } from "@/platform/permissions/catalog";

// Only routes that exist are listed (the navigation test checks every href against src/app).
export const ACCOUNTING_TABS: { key: string; href: string; permission: Permission }[] = [
  { key: "journal", href: "/accounting", permission: "accounting.entries.view" },
  { key: "newEntry", href: "/accounting/entries/new", permission: "accounting.entries.create" },
  { key: "ledger", href: "/accounting/ledger", permission: "accounting.entries.view" },
  { key: "balance", href: "/accounting/balance", permission: "accounting.entries.view" },
  { key: "accounts", href: "/accounting/accounts", permission: "accounting.entries.view" },
  { key: "lettering", href: "/accounting/lettering", permission: "accounting.lettering.view" },
  { key: "bank", href: "/accounting/bank", permission: "accounting.bank.view" },
  { key: "statements", href: "/accounting/statements", permission: "accounting.entries.view" },
  { key: "vat", href: "/accounting/vat", permission: "accounting.vat.view" },
];
