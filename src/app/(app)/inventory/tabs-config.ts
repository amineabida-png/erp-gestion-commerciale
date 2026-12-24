import type { Permission } from "@/platform/permissions/catalog";

// Only routes that exist are listed (the navigation test checks every href against src/app).
export const INVENTORY_TABS: { key: string; href: string; permission: Permission }[] = [
  { key: "stock", href: "/inventory", permission: "inventory.stock.view" },
  { key: "moves", href: "/inventory/moves", permission: "inventory.stock.view" },
  { key: "transfers", href: "/inventory/transfers", permission: "inventory.transfers.view" },
  { key: "lots", href: "/inventory/lots", permission: "inventory.stock.view" },
];
