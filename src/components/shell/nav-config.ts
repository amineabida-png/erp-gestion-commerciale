import type { Permission } from "@/platform/permissions/catalog";
import type { ModuleKey } from "@/platform/tenancy/modules";

export type NavIcon =
  | "dashboard" | "company" | "branches" | "warehouses" | "fiscalYears" | "sequences"
  | "modules" | "members" | "roles" | "audit" | "taxes" | "support" | "subscription"
  | "customers" | "products" | "categories"
  | "quotes" | "orders" | "deliveries" | "invoices" | "creditNotes" | "payments" | "cash" | "stock" | "accounting" | "pos" | "posTickets"
  | "suppliers" | "purchaseRequests" | "purchaseOrders" | "purchaseReceipts" | "purchaseInvoices" | "purchaseCreditNotes" | "supplierPayments" | "expenses" | "vat" | "commissions"
  | "reports" | "dunning" | "imports" | "prices" | "apiKeys";

export type NavItem = {
  key: NavIcon;
  href: string;
  section: "main" | "settings";
  /** null = every member of the company */
  permission: Permission | null;
  /** Every listed module must be on. Delivery notes and supplier receipts stay available without stock (services
   *  company, owner's decision of 24/12/2026): they then move no quantity. */
  module?: ModuleKey | readonly ModuleKey[];
};

// Only routes that exist are listed (a unit test checks every href against src/app).
export const NAV_ITEMS: readonly NavItem[] = [
  { key: "dashboard", href: "/", section: "main", permission: null },
  { key: "quotes", href: "/sales/quotes", section: "main", permission: "sales.quotes.view", module: "sales" },
  { key: "orders", href: "/sales/orders", section: "main", permission: "sales.orders.view", module: "sales" },
  { key: "deliveries", href: "/sales/deliveries", section: "main", permission: "sales.deliveries.view", module: "sales" },
  { key: "invoices", href: "/sales/invoices", section: "main", permission: "sales.invoices.view", module: "sales" },
  { key: "creditNotes", href: "/sales/credit-notes", section: "main", permission: "sales.credit_notes.view", module: "sales" },
  { key: "payments", href: "/sales/payments", section: "main", permission: "sales.payments.view", module: "sales" },
  { key: "dunning", href: "/sales/dunning", section: "main", permission: "sales.dunning.view", module: "sales" },
  { key: "commissions", href: "/sales/commissions", section: "main", permission: "sales.commissions.view", module: "sales" },
  { key: "purchaseRequests", href: "/purchases/requests", section: "main", permission: "purchases.requests.view", module: "purchases" },
  { key: "purchaseOrders", href: "/purchases/orders", section: "main", permission: "purchases.orders.view", module: "purchases" },
  { key: "purchaseReceipts", href: "/purchases/receipts", section: "main", permission: "purchases.receipts.view", module: "purchases" },
  { key: "purchaseInvoices", href: "/purchases/invoices", section: "main", permission: "purchases.invoices.view", module: "purchases" },
  { key: "purchaseCreditNotes", href: "/purchases/credit-notes", section: "main", permission: "purchases.credit_notes.view", module: "purchases" },
  { key: "supplierPayments", href: "/purchases/payments", section: "main", permission: "purchases.payments.view", module: "purchases" },
  { key: "expenses", href: "/expenses", section: "main", permission: "expenses.expenses.view", module: "expenses" },
  { key: "pos", href: "/pos", section: "main", permission: "pos.tickets.create", module: "cash" },
  { key: "posTickets", href: "/pos/tickets", section: "main", permission: "pos.tickets.view", module: "cash" },
  { key: "cash", href: "/cash", section: "main", permission: "cash.registers.view", module: "cash" },
  { key: "stock", href: "/inventory", section: "main", permission: "inventory.stock.view", module: "inventory" },
  { key: "accounting", href: "/accounting", section: "main", permission: "accounting.entries.view", module: "accounting" },
  { key: "vat", href: "/accounting/vat", section: "main", permission: "accounting.vat.view", module: "accounting" },
  { key: "reports", href: "/reports", section: "main", permission: "reports.analytics.view", module: "sales" },
  { key: "customers", href: "/customers", section: "main", permission: "crm.customers.view", module: "crm" },
  { key: "prices", href: "/customers/prices", section: "main", permission: "catalog.prices.view", module: "crm" },
  { key: "suppliers", href: "/purchases/suppliers", section: "main", permission: "purchases.suppliers.view", module: "purchases" },
  { key: "products", href: "/products", section: "main", permission: "catalog.products.view", module: "catalog" },
  { key: "categories", href: "/products/categories", section: "main", permission: "catalog.categories.view", module: "catalog" },
  { key: "imports", href: "/imports", section: "settings", permission: "data.imports.create" },
  { key: "company", href: "/settings/company", section: "settings", permission: "settings.company.view" },
  { key: "branches", href: "/settings/branches", section: "settings", permission: "settings.branches.view" },
  { key: "warehouses", href: "/settings/warehouses", section: "settings", permission: "settings.warehouses.view" },
  { key: "fiscalYears", href: "/settings/fiscal-years", section: "settings", permission: "settings.fiscal_years.view" },
  { key: "sequences", href: "/settings/sequences", section: "settings", permission: "settings.sequences.view" },
  { key: "modules", href: "/settings/modules", section: "settings", permission: "settings.modules.view" },
  { key: "members", href: "/settings/members", section: "settings", permission: "users.members.view" },
  { key: "roles", href: "/settings/roles", section: "settings", permission: "users.roles.view" },
  { key: "taxes", href: "/settings/taxes", section: "settings", permission: "settings.taxes.view" },
  { key: "audit", href: "/settings/audit", section: "settings", permission: "audit.logs.view" },
  { key: "support", href: "/settings/support", section: "settings", permission: "support.grants.view" },
  { key: "apiKeys", href: "/settings/api-keys", section: "settings", permission: "settings.api_keys.view" },
  { key: "subscription", href: "/settings/subscription", section: "settings", permission: "settings.subscription.view" },
];

export type NavSection = { key: NavItem["section"]; items: NavItem[] };

export function buildNav(permissions: ReadonlySet<string>, enabledModules: ReadonlySet<string>): NavSection[] {
  const visible = NAV_ITEMS.filter(
    (i) => (i.permission === null || permissions.has(i.permission)) && (!i.module || ([] as ModuleKey[]).concat(i.module).every((m) => enabledModules.has(m))),
  );
  return (["main", "settings"] as const)
    .map((key) => ({ key, items: visible.filter((i) => i.section === key) }))
    .filter((s) => s.items.length > 0);
}
