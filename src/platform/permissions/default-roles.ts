import { PERMISSIONS, type Permission } from "./catalog";

export type RoleKey =
  | "admin" | "general_manager" | "sales_director" | "finance_manager" | "purchasing_manager"
  | "stock_manager" | "sales_rep" | "cashier" | "accountant" | "external_accountant"
  | "manager" | "basic_user";

export type LocalizedName = { fr: string; ar: string; en: string };

export type DefaultRole = { key: RoleKey; name: LocalizedName; permissions: Permission[] | "ALL" };

const allViews = PERMISSIONS.filter((p) => p.endsWith(".view"));

// Phase 1 only covers platform/settings resources; business roles gain their module
// permissions (sales, stock, cash…) in the phases that build those modules.
export const DEFAULT_ROLES: readonly DefaultRole[] = [
  { key: "admin", name: { fr: "Administrateur", ar: "مدير النظام", en: "Administrator" }, permissions: "ALL" },
  {
    key: "general_manager",
    name: { fr: "Directeur général", ar: "المدير العام", en: "General manager" },
    permissions: [
      ...allViews, "settings.company.update", "settings.branches.create", "settings.branches.update",
      "settings.warehouses.create", "settings.warehouses.update", "audit.logs.export", "settings.subscription.update",
    ],
  },
  {
    key: "sales_director",
    name: { fr: "Directeur commercial", ar: "المدير التجاري", en: "Sales director" },
    permissions: ["settings.company.view", "settings.branches.view", "settings.warehouses.view", "users.members.view"],
  },
  {
    key: "finance_manager",
    name: { fr: "Responsable financier", ar: "المسؤول المالي", en: "Finance manager" },
    permissions: [
      "settings.company.view", "settings.fiscal_years.view", "settings.fiscal_years.create",
      "settings.fiscal_years.update", "settings.fiscal_years.validate", "settings.sequences.view",
      "settings.taxes.view", "audit.logs.view", "settings.subscription.view", "settings.subscription.update",
    ],
  },
  {
    key: "purchasing_manager",
    name: { fr: "Responsable des achats", ar: "مسؤول المشتريات", en: "Purchasing manager" },
    permissions: ["settings.company.view", "settings.branches.view", "settings.warehouses.view"],
  },
  {
    key: "stock_manager",
    name: { fr: "Responsable des stocks", ar: "مسؤول المخزون", en: "Stock manager" },
    permissions: [
      "settings.company.view", "settings.branches.view", "settings.warehouses.view",
      "settings.warehouses.create", "settings.warehouses.update",
    ],
  },
  {
    key: "sales_rep",
    name: { fr: "Commercial", ar: "مندوب المبيعات", en: "Sales representative" },
    permissions: ["settings.company.view", "settings.branches.view"],
  },
  {
    key: "cashier",
    name: { fr: "Caissier", ar: "أمين الصندوق", en: "Cashier" },
    permissions: ["settings.company.view", "settings.branches.view"],
  },
  {
    key: "accountant",
    name: { fr: "Comptable", ar: "محاسب", en: "Accountant" },
    permissions: [
      "settings.company.view", "settings.fiscal_years.view", "settings.sequences.view",
      "settings.taxes.view", "audit.logs.view", "settings.subscription.view",
    ],
  },
  {
    key: "external_accountant",
    name: { fr: "Expert-comptable externe", ar: "محاسب خارجي", en: "External accountant" },
    permissions: [
      "settings.company.view", "settings.fiscal_years.view", "settings.taxes.view",
      "audit.logs.view", "audit.logs.export", "settings.subscription.view",
    ],
  },
  {
    key: "manager",
    name: { fr: "Gestionnaire", ar: "مسير", en: "Manager" },
    permissions: [
      "settings.company.view", "settings.branches.view", "settings.branches.update",
      "settings.warehouses.view", "settings.warehouses.update", "users.members.view",
    ],
  },
  {
    key: "basic_user",
    name: { fr: "Utilisateur simple", ar: "مستخدم عادي", en: "Basic user" },
    permissions: ["settings.company.view", "settings.branches.view"],
  },
];

export function resolveRolePermissions(role: DefaultRole): Permission[] {
  return role.permissions === "ALL" ? [...PERMISSIONS] : [...new Set(role.permissions)];
}
