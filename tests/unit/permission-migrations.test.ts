import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES, resolveRolePermissions } from "@/platform/permissions/default-roles";

// A data migration grants new permissions to the system roles of existing companies. It must match
// default-roles.ts exactly: otherwise existing companies and new ones get different rights.
function grantsOf(file: string): Map<string, Set<string>> {
  const sql = readFileSync(file, "utf8");
  const out = new Map<string, Set<string>>();
  for (const [, role, perm] of sql.matchAll(/\('([a-z_]+)',\s*'([a-z_.]+)'\)/g)) {
    if (!out.has(role)) out.set(role, new Set());
    out.get(role)!.add(perm);
  }
  return out;
}

describe("migrations de droits ↔ rôles par défaut", () => {
  it("phase 3 lot A : chaque rôle système reçoit exactement ses droits clients et catalogue", () => {
    const grants = grantsOf("prisma/migrations/20261222100100_crm_catalog_permissions/migration.sql");
    const isNew = (p: string) => (p.startsWith("crm.") || p.startsWith("catalog.")) && p !== "crm.customers.validate" && !p.startsWith("catalog.prices."); // vague D
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter(isNew).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });

  it("phase 3 lot B : chaque rôle système reçoit exactement ses droits de vente", () => {
    const grants = grantsOf("prisma/migrations/20261223100100_sales_permissions/migration.sql");
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter((p) => p.startsWith("sales.") && !p.startsWith("sales.payments.") && !p.startsWith("sales.commissions.") && !p.startsWith("sales.dunning.")).sort(); // encaissements : lot C ; commissions : vague C
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });

  it("phase 3 lot C : chaque rôle système reçoit exactement ses droits d'encaissement et de caisse", () => {
    const grants = grantsOf("prisma/migrations/20261225100100_payments_permissions/migration.sql");
    const isNew = (p: string) => p.startsWith("sales.payments.") || p.startsWith("cash.");
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter(isNew).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });

  it("vague A : chaque rôle système reçoit exactement ses droits d'achats et de dépenses", () => {
    const grants = grantsOf("prisma/migrations/20261229100100_purchases_permissions/migration.sql");
    const isNew = (p: string) => (p.startsWith("purchases.") || p.startsWith("expenses.")) && p !== "purchases.suppliers.validate"; // vague D
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter(isNew).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });

  it("phase 3 lot D : chaque rôle système reçoit exactement ses droits de stock et de comptabilité", () => {
    const grants = grantsOf("prisma/migrations/20261226100100_stock_accounting_permissions/migration.sql");
    const isNew = (p: string) => p.startsWith("inventory.stock.") || p === "accounting.entries.view" || p === "accounting.entries.export";
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter(isNew).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });
  it("phase 4 : chaque rôle système reçoit exactement ses droits de point de vente", () => {
    const grants = grantsOf("prisma/migrations/20261227100100_pos_permissions/migration.sql");
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter((p) => p.startsWith("pos.")).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });
  it("vague B : chaque rôle système reçoit exactement ses droits de comptabilité complète, de TVA et de réouverture", () => {
    const grants = grantsOf("prisma/migrations/20261230100100_accounting_vat_permissions/migration.sql");
    const isNew = (p: string) => p === "accounting.entries.create" || p === "settings.fiscal_years.cancel" || /^accounting\.(lettering|bank|vat)\./.test(p);
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter(isNew).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });
  it("vague C : chaque rôle système reçoit exactement ses droits de transferts et de commissions", () => {
    const grants = grantsOf("prisma/migrations/20261231100100_stock_sales_reps_permissions/migration.sql");
    const isNew = (p: string) => /^(inventory\.transfers|sales\.commissions)\./.test(p);
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter(isNew).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });

  it("vague D : chaque rôle système reçoit exactement ses nouveaux droits (conventions, rapports, import, relances, tarifs, API)", () => {
    const grants = grantsOf("prisma/migrations/20270101100100_payment_term_permissions/migration.sql");
    const isNew = (p: string) => /^(crm\.customers\.validate|purchases\.suppliers\.validate|reports\.|data\.imports\.|sales\.dunning\.|catalog\.prices\.|settings\.api_keys\.)/.test(p);
    for (const role of DEFAULT_ROLES) {
      const expected = resolveRolePermissions(role).filter(isNew).sort();
      expect([...(grants.get(role.key) ?? [])].sort(), role.key).toEqual(expected);
    }
  });
});
