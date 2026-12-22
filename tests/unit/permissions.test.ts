import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "@/platform/permissions/catalog";
import { DEFAULT_ROLES, resolveRolePermissions } from "@/platform/permissions/default-roles";
import { can } from "@/platform/permissions/can";

const role = (key: string) => {
  const r = DEFAULT_ROLES.find((x) => x.key === key);
  if (!r) throw new Error(`rôle ${key} absent`);
  return new Set(resolveRolePermissions(r));
};

describe("catalogue des permissions", () => {
  it("compte les 12 rôles par défaut demandés", () => {
    expect(DEFAULT_ROLES.map((r) => r.key).sort()).toEqual(
      [
        "accountant", "admin", "basic_user", "cashier", "external_accountant", "finance_manager",
        "general_manager", "manager", "purchasing_manager", "sales_director", "sales_rep", "stock_manager",
      ].sort(),
    );
  });

  it("chaque permission des rôles par défaut existe dans le catalogue", () => {
    const catalog = new Set<string>(PERMISSIONS);
    for (const r of DEFAULT_ROLES) for (const p of resolveRolePermissions(r)) expect(catalog.has(p)).toBe(true);
  });

  it("phase 3 lot A : clients et catalogue répartis selon les métiers", () => {
    expect(role("sales_rep").has("crm.customers.create")).toBe(true);
    expect(role("sales_rep").has("crm.customers.delete")).toBe(false);
    expect(role("sales_rep").has("catalog.costs.view")).toBe(false);
    expect(role("stock_manager").has("catalog.costs.view")).toBe(true);
    expect(role("stock_manager").has("catalog.products.delete")).toBe(true);
    expect(role("cashier").has("crm.customers.create")).toBe(false);
    expect(role("external_accountant").has("crm.customers.view")).toBe(true);
    expect(role("basic_user").has("catalog.products.view")).toBe(true);
  });

  it("phase 3 lot B : documents de vente répartis selon les métiers", () => {
    // Catalogue : devis, commandes, livraisons annulables ; factures et avoirs jamais (avoir obligatoire).
    expect(PERMISSIONS).toContain("sales.quotes.cancel");
    expect(PERMISSIONS).not.toContain("sales.invoices.cancel");
    expect(PERMISSIONS).not.toContain("sales.credit_notes.cancel");
    expect(role("sales_rep").has("sales.quotes.validate")).toBe(true);
    expect(role("sales_rep").has("sales.invoices.create")).toBe(true);
    expect(role("sales_rep").has("sales.invoices.validate")).toBe(false);
    expect(role("sales_rep").has("sales.credit_notes.create")).toBe(false);
    expect(role("accountant").has("sales.invoices.validate")).toBe(true);
    expect(role("accountant").has("sales.credit_notes.validate")).toBe(true);
    expect(role("stock_manager").has("sales.deliveries.validate")).toBe(true);
    expect(role("stock_manager").has("sales.invoices.view")).toBe(false);
    expect(role("external_accountant").has("sales.invoices.view")).toBe(true);
    expect(role("external_accountant").has("sales.invoices.create")).toBe(false);
    expect(role("general_manager").has("sales.credit_notes.validate")).toBe(true);
    expect([...role("basic_user")].some((p) => p.startsWith("sales."))).toBe(false);
    expect([...role("purchasing_manager")].some((p) => p.startsWith("sales."))).toBe(false);
  });

  it("admin a toutes les permissions", () => {
    expect(role("admin").size).toBe(PERMISSIONS.length);
  });

  it("basic_user n'a aucune permission delete, validate ni users.*", () => {
    for (const p of role("basic_user")) {
      expect(p).not.toMatch(/\.(delete|validate)$/);
      expect(p.startsWith("users.")).toBe(false);
    }
  });

  it("external_accountant lit l'audit et les exercices mais ne crée pas de membres", () => {
    const r = role("external_accountant");
    expect(can(r, "audit.logs.view")).toBe(true);
    expect(can(r, "settings.fiscal_years.view")).toBe(true);
    expect(can(r, "users.members.create")).toBe(false);
  });

  it("chaque rôle a un nom en fr, ar et en", () => {
    for (const r of DEFAULT_ROLES) {
      expect(r.name.fr.length).toBeGreaterThan(0);
      expect(r.name.ar.length).toBeGreaterThan(0);
      expect(r.name.en.length).toBeGreaterThan(0);
    }
  });

  it("le catalogue ne contient pas de doublon", () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });
});
