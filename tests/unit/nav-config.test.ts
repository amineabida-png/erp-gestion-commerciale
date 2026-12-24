import { describe, expect, it } from "vitest";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { NAV_ITEMS, buildNav } from "@/components/shell/nav-config";
import { ACCOUNTING_TABS } from "@/app/(app)/accounting/tabs-config";
import { INVENTORY_TABS } from "@/app/(app)/inventory/tabs-config";
import { DEFAULT_ROLES, resolveRolePermissions } from "@/platform/permissions/default-roles";

const perms = (key: string) => new Set(resolveRolePermissions(DEFAULT_ROLES.find((r) => r.key === key)!));

function appRoutes(dir = path.join(process.cwd(), "src/app")): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...appRoutes(full));
    else if (name === "page.tsx") {
      const rel = path.relative(path.join(process.cwd(), "src/app"), path.dirname(full)).split(path.sep)
        .filter((seg) => !(seg.startsWith("(") && seg.endsWith(")")));
      out.push("/" + rel.join("/"));
    }
  }
  return out;
}

describe("navigation", () => {
  it("chaque lien de navigation correspond à une page existante", () => {
    const routes = new Set(appRoutes());
    for (const item of NAV_ITEMS) expect(routes.has(item.href), item.href).toBe(true);
  });

  it("chaque onglet de la comptabilité correspond à une page existante", () => {
    const routes = new Set(appRoutes());
    for (const tab of ACCOUNTING_TABS) expect(routes.has(tab.href), tab.href).toBe(true);
    for (const tab of INVENTORY_TABS) expect(routes.has(tab.href), tab.href).toBe(true);
  });

  it("basic_user ne voit aucun écran d'administration", () => {
    const keys = buildNav(perms("basic_user"), new Set()).flatMap((s) => s.items.map((i) => i.key));
    for (const k of ["members", "roles", "modules", "audit", "sequences", "fiscalYears"]) expect(keys).not.toContain(k);
    expect(keys).toContain("dashboard");
  });

  it("l'admin voit tous les écrans quand les modules sont activés", () => {
    const keys = buildNav(perms("admin"), new Set(["crm", "catalog", "sales", "purchases", "expenses", "cash", "inventory", "accounting"])).flatMap((s) => s.items.map((i) => i.key));
    expect(keys).toEqual(NAV_ITEMS.map((i) => i.key));
  });

  it("sans stock : bons de livraison et réceptions restent (société de services) ; seul le menu Stock disparaît", () => {
    const keys = buildNav(perms("admin"), new Set(["crm", "catalog", "sales", "purchases", "expenses", "cash", "accounting"])).flatMap((s) => s.items.map((i) => i.key));
    expect(keys).toContain("deliveries");
    expect(keys).toContain("purchaseReceipts");
    expect(keys).not.toContain("stock");
    expect(keys).toEqual(expect.arrayContaining(["quotes", "orders", "invoices", "creditNotes", "purchaseInvoices"]));
  });

  it("une entrée de module est masquée quand le module est désactivé", () => {
    const keys = buildNav(perms("admin"), new Set()).flatMap((s) => s.items.map((i) => i.key));
    expect(keys).not.toContain("customers");
    expect(keys).toContain("company");
  });

  it("l'expert-comptable externe voit l'audit et les exercices, pas les membres", () => {
    const keys = buildNav(perms("external_accountant"), new Set()).flatMap((s) => s.items.map((i) => i.key));
    expect(keys).toEqual(expect.arrayContaining(["audit", "fiscalYears"]));
    expect(keys).not.toContain("members");
  });

  it("une section vide n'est pas affichée", () => {
    const sections = buildNav(new Set(), new Set());
    expect(sections.every((s) => s.items.length > 0)).toBe(true);
  });

  it("ventes : chaque métier voit ses documents ; rien sans le module", () => {
    const keys = (role: string, mods = ["crm", "catalog", "sales", "inventory"]) => buildNav(perms(role), new Set(mods)).flatMap((s) => s.items.map((i) => i.key));
    expect(keys("sales_rep")).toEqual(expect.arrayContaining(["quotes", "orders", "deliveries", "invoices"]));
    expect(keys("sales_rep")).not.toContain("creditNotes");
    expect(keys("stock_manager")).toEqual(expect.arrayContaining(["orders", "deliveries"]));
    expect(keys("stock_manager")).not.toContain("invoices");
    expect(keys("accountant")).toContain("creditNotes");
    expect(keys("admin", ["crm", "catalog"])).not.toContain("invoices");
  });
});

