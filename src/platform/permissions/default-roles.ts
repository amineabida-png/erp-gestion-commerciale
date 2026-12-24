import { PERMISSIONS, type Permission } from "./catalog";

export type RoleKey =
  | "admin" | "general_manager" | "sales_director" | "finance_manager" | "purchasing_manager"
  | "stock_manager" | "sales_rep" | "cashier" | "accountant" | "external_accountant"
  | "manager" | "basic_user";

export type LocalizedName = { fr: string; ar: string; en: string };

export type DefaultRole = { key: RoleKey; name: LocalizedName; permissions: Permission[] | "ALL" };

const allViews = PERMISSIONS.filter((p) => p.endsWith(".view"));

// Business roles gain their module permissions in the phases that build those modules
// (phase 3 lot A: customers and catalogue; lot B: sales documents). A data migration grants them to existing system roles.
export const DEFAULT_ROLES: readonly DefaultRole[] = [
  { key: "admin", name: { fr: "Administrateur", ar: "مدير النظام", en: "Administrator" }, permissions: "ALL" },
  {
    key: "general_manager",
    name: { fr: "Directeur général", ar: "المدير العام", en: "General manager" },
    permissions: [
      ...allViews, "settings.company.update", "settings.branches.create", "settings.branches.update",
      "settings.warehouses.create", "settings.warehouses.update", "audit.logs.export", "settings.subscription.update", "crm.customers.create", "crm.customers.update", "catalog.products.create", "catalog.products.update", "catalog.categories.create", "catalog.categories.update", "sales.quotes.create", "sales.quotes.update", "sales.quotes.validate", "sales.quotes.cancel", "sales.orders.create", "sales.orders.update", "sales.orders.validate", "sales.orders.cancel", "sales.deliveries.create", "sales.deliveries.update", "sales.deliveries.validate", "sales.deliveries.cancel", "sales.invoices.create", "sales.invoices.update", "sales.invoices.validate", "sales.credit_notes.create", "sales.credit_notes.update", "sales.credit_notes.validate", "sales.payments.create", "sales.payments.cancel", "cash.registers.create", "cash.registers.update", "cash.sessions.create", "cash.sessions.update", "inventory.stock.create", "inventory.stock.update", "accounting.entries.export", "pos.tickets.view", "pos.tickets.create", "pos.tickets.cancel", "pos.tickets.invoice", "purchases.suppliers.create", "purchases.suppliers.update", "purchases.requests.create", "purchases.requests.update", "purchases.requests.validate", "purchases.requests.cancel", "purchases.orders.create", "purchases.orders.update", "purchases.orders.validate", "purchases.orders.cancel", "purchases.receipts.create", "purchases.receipts.update", "purchases.receipts.validate", "purchases.receipts.cancel", "purchases.invoices.create", "purchases.invoices.update", "purchases.invoices.validate", "purchases.credit_notes.create", "purchases.credit_notes.update", "purchases.credit_notes.validate", "purchases.payments.create", "purchases.payments.cancel", "expenses.expenses.create", "expenses.expenses.cancel", "inventory.transfers.view", "inventory.transfers.create", "inventory.transfers.validate", "inventory.transfers.cancel", "sales.commissions.view", "sales.commissions.update", "sales.commissions.validate", "crm.customers.validate", "purchases.suppliers.validate", "reports.analytics.export", "data.imports.create", "sales.dunning.create", "catalog.prices.update"],
  },
  {
    key: "sales_director",
    name: { fr: "Directeur commercial", ar: "المدير التجاري", en: "Sales director" },
    permissions: ["settings.company.view", "settings.branches.view", "settings.warehouses.view", "users.members.view", "crm.customers.view", "crm.customers.create", "crm.customers.update", "crm.customers.delete", "catalog.products.view", "catalog.categories.view", "sales.quotes.view", "sales.quotes.create", "sales.quotes.update", "sales.quotes.validate", "sales.quotes.cancel", "sales.orders.view", "sales.orders.create", "sales.orders.update", "sales.orders.validate", "sales.orders.cancel", "sales.deliveries.view", "sales.deliveries.create", "sales.deliveries.update", "sales.deliveries.validate", "sales.deliveries.cancel", "sales.invoices.view", "sales.invoices.create", "sales.invoices.update", "sales.credit_notes.view", "sales.payments.view", "inventory.stock.view", "sales.commissions.view", "sales.commissions.update", "reports.analytics.view", "reports.analytics.export", "sales.dunning.view", "sales.dunning.create", "catalog.prices.view", "catalog.prices.update"],
  },
  {
    key: "finance_manager",
    name: { fr: "Responsable financier", ar: "المسؤول المالي", en: "Finance manager" },
    permissions: [
      "settings.company.view", "settings.fiscal_years.view", "settings.fiscal_years.create",
      "settings.fiscal_years.update", "settings.fiscal_years.validate", "settings.sequences.view",
      "settings.taxes.view", "audit.logs.view", "settings.subscription.view", "settings.subscription.update", "crm.customers.view", "crm.customers.update", "catalog.products.view", "catalog.costs.view", "sales.quotes.view", "sales.orders.view", "sales.deliveries.view", "sales.invoices.view", "sales.invoices.create", "sales.invoices.update", "sales.invoices.validate", "sales.credit_notes.view", "sales.credit_notes.create", "sales.credit_notes.update", "sales.credit_notes.validate", "sales.payments.view", "sales.payments.create", "sales.payments.cancel", "cash.registers.view", "cash.registers.create", "cash.registers.update", "cash.sessions.view", "cash.sessions.create", "cash.sessions.update", "inventory.stock.view", "accounting.entries.view", "accounting.entries.export", "pos.tickets.view", "pos.tickets.create", "pos.tickets.cancel", "pos.tickets.invoice", "purchases.suppliers.view", "purchases.requests.view", "purchases.orders.view", "purchases.receipts.view", "purchases.invoices.view", "purchases.credit_notes.view", "purchases.payments.view", "expenses.expenses.view", "purchases.suppliers.create", "purchases.suppliers.update", "purchases.invoices.create", "purchases.invoices.update", "purchases.invoices.validate", "purchases.credit_notes.create", "purchases.credit_notes.update", "purchases.credit_notes.validate", "purchases.payments.create", "purchases.payments.cancel", "expenses.expenses.create", "expenses.expenses.cancel", "accounting.entries.create", "accounting.lettering.view", "accounting.lettering.update", "accounting.bank.view", "accounting.bank.create", "accounting.bank.update", "accounting.vat.view", "accounting.vat.update", "accounting.vat.validate", "sales.commissions.view", "sales.commissions.validate", "crm.customers.validate", "purchases.suppliers.validate", "reports.analytics.view", "reports.analytics.export", "sales.dunning.view", "sales.dunning.create", "data.imports.create", "catalog.prices.view"],
  },
  {
    key: "purchasing_manager",
    name: { fr: "Responsable des achats", ar: "مسؤول المشتريات", en: "Purchasing manager" },
    permissions: ["settings.company.view", "settings.branches.view", "settings.warehouses.view", "catalog.products.view", "catalog.products.create", "catalog.products.update", "catalog.categories.view", "catalog.categories.create", "catalog.categories.update", "catalog.costs.view", "inventory.stock.view", "purchases.suppliers.view", "purchases.suppliers.create", "purchases.suppliers.update", "purchases.requests.view", "purchases.requests.create", "purchases.requests.update", "purchases.requests.validate", "purchases.requests.cancel", "purchases.orders.view", "purchases.orders.create", "purchases.orders.update", "purchases.orders.validate", "purchases.orders.cancel", "purchases.receipts.view", "purchases.receipts.create", "purchases.receipts.update", "purchases.receipts.validate", "purchases.receipts.cancel", "purchases.invoices.view", "purchases.invoices.create", "purchases.invoices.update", "purchases.invoices.validate", "purchases.credit_notes.view", "purchases.credit_notes.create", "purchases.credit_notes.update", "purchases.credit_notes.validate", "purchases.payments.view", "expenses.expenses.view", "catalog.prices.view", "data.imports.create"],
  },
  {
    key: "stock_manager",
    name: { fr: "Responsable des stocks", ar: "مسؤول المخزون", en: "Stock manager" },
    permissions: [
      "settings.company.view", "settings.branches.view", "settings.warehouses.view",
      "settings.warehouses.create", "settings.warehouses.update", "catalog.products.view", "catalog.products.create", "catalog.products.update", "catalog.products.delete", "catalog.categories.view", "catalog.categories.create", "catalog.categories.update", "catalog.categories.delete", "catalog.costs.view", "sales.orders.view", "sales.deliveries.view", "sales.deliveries.create", "sales.deliveries.update", "sales.deliveries.validate", "sales.deliveries.cancel", "inventory.stock.view", "inventory.stock.create", "inventory.stock.update", "purchases.suppliers.view", "purchases.orders.view", "purchases.receipts.view", "purchases.receipts.create", "purchases.receipts.update", "purchases.receipts.validate", "purchases.receipts.cancel", "inventory.transfers.view", "inventory.transfers.create", "inventory.transfers.validate", "inventory.transfers.cancel", "data.imports.create"],
  },
  {
    key: "sales_rep",
    name: { fr: "Commercial", ar: "مندوب المبيعات", en: "Sales representative" },
    permissions: ["settings.company.view", "settings.branches.view", "crm.customers.view", "crm.customers.create", "crm.customers.update", "catalog.products.view", "catalog.categories.view", "sales.quotes.view", "sales.quotes.create", "sales.quotes.update", "sales.quotes.validate", "sales.quotes.cancel", "sales.orders.view", "sales.orders.create", "sales.orders.update", "sales.orders.validate", "sales.orders.cancel", "sales.deliveries.view", "sales.invoices.view", "sales.invoices.create", "sales.invoices.update", "sales.payments.view", "inventory.stock.view", "sales.commissions.view", "catalog.prices.view"],
  },
  {
    key: "cashier",
    name: { fr: "Caissier", ar: "أمين الصندوق", en: "Cashier" },
    permissions: ["settings.company.view", "settings.branches.view", "crm.customers.view", "catalog.products.view", "sales.invoices.view", "sales.payments.view", "sales.payments.create", "cash.registers.view", "cash.sessions.view", "cash.sessions.create", "cash.sessions.update", "pos.tickets.view", "pos.tickets.create", "expenses.expenses.view", "expenses.expenses.create", "catalog.prices.view"],
  },
  {
    key: "accountant",
    name: { fr: "Comptable", ar: "محاسب", en: "Accountant" },
    permissions: [
      "settings.company.view", "settings.fiscal_years.view", "settings.sequences.view",
      "settings.taxes.view", "audit.logs.view", "settings.subscription.view", "crm.customers.view", "catalog.products.view", "catalog.costs.view", "sales.quotes.view", "sales.orders.view", "sales.deliveries.view", "sales.invoices.view", "sales.invoices.create", "sales.invoices.update", "sales.invoices.validate", "sales.credit_notes.view", "sales.credit_notes.create", "sales.credit_notes.update", "sales.credit_notes.validate", "sales.payments.view", "sales.payments.create", "cash.registers.view", "cash.sessions.view", "inventory.stock.view", "accounting.entries.view", "accounting.entries.export", "pos.tickets.view", "purchases.suppliers.view", "purchases.requests.view", "purchases.orders.view", "purchases.receipts.view", "purchases.invoices.view", "purchases.credit_notes.view", "purchases.payments.view", "expenses.expenses.view", "purchases.invoices.create", "purchases.invoices.update", "purchases.invoices.validate", "purchases.credit_notes.create", "purchases.credit_notes.update", "purchases.credit_notes.validate", "purchases.payments.create", "expenses.expenses.create", "accounting.entries.create", "accounting.lettering.view", "accounting.lettering.update", "accounting.bank.view", "accounting.bank.create", "accounting.bank.update", "accounting.vat.view", "accounting.vat.update", "accounting.vat.validate", "sales.commissions.view", "reports.analytics.view", "reports.analytics.export", "sales.dunning.view"],
  },
  {
    key: "external_accountant",
    name: { fr: "Expert-comptable externe", ar: "محاسب خارجي", en: "External accountant" },
    permissions: [
      "settings.company.view", "settings.fiscal_years.view", "settings.taxes.view",
      "audit.logs.view", "audit.logs.export", "settings.subscription.view", "crm.customers.view", "catalog.products.view", "catalog.costs.view", "sales.invoices.view", "sales.credit_notes.view", "sales.payments.view", "cash.registers.view", "cash.sessions.view", "inventory.stock.view", "accounting.entries.view", "accounting.entries.export", "pos.tickets.view", "purchases.suppliers.view", "purchases.invoices.view", "purchases.credit_notes.view", "purchases.payments.view", "expenses.expenses.view", "accounting.lettering.view", "accounting.bank.view", "accounting.vat.view", "reports.analytics.view", "reports.analytics.export"],
  },
  {
    key: "manager",
    name: { fr: "Gestionnaire", ar: "مسير", en: "Manager" },
    permissions: [
      "settings.company.view", "settings.branches.view", "settings.branches.update",
      "settings.warehouses.view", "settings.warehouses.update", "users.members.view", "crm.customers.view", "crm.customers.update", "catalog.products.view", "catalog.products.update", "catalog.categories.view", "sales.quotes.view", "sales.orders.view", "sales.deliveries.view", "sales.invoices.view", "sales.credit_notes.view", "sales.deliveries.create", "sales.deliveries.update", "sales.deliveries.validate", "sales.payments.view", "cash.registers.view", "cash.sessions.view", "inventory.stock.view", "inventory.stock.create", "pos.tickets.view", "pos.tickets.create", "purchases.suppliers.view", "purchases.orders.view", "purchases.receipts.view", "purchases.receipts.create", "purchases.receipts.update", "purchases.receipts.validate", "expenses.expenses.view", "expenses.expenses.create", "inventory.transfers.view", "inventory.transfers.create", "inventory.transfers.validate", "catalog.prices.view"],
  },
  {
    key: "basic_user",
    name: { fr: "Utilisateur simple", ar: "مستخدم عادي", en: "Basic user" },
    permissions: ["settings.company.view", "settings.branches.view", "catalog.products.view"],
  },
];

export function resolveRolePermissions(role: DefaultRole): Permission[] {
  return role.permissions === "ALL" ? [...PERMISSIONS] : [...new Set(role.permissions)];
}
