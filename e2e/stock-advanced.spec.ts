import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";
import { useUnlimitedPlan } from "./helpers/seed";

// Vague C : deux entrepôts, produit suivi par lot, stock minimum, transfert expédié puis reçu, BL en FEFO, commissions.
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.67.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

async function expectNoRawKeys(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\b(inventory|commissions|stockValidate|products|sales|errors|units)\.[a-zA-Z_]+\b/);
}
async function confirm(page: Page, button: string) {
  await page.getByRole("button", { name: button }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
}
async function warehouse(page: Page, code: string, name: string) {
  await page.goto("/settings/warehouses");
  await page.getByRole("button", { name: "Nouvel entrepôt" }).first().click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Code" }).fill(code);
  await page.getByRole("dialog").getByRole("textbox", { name: "Nom" }).fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();
}

test("stock avancé : lots, minimum, transfert, BL en FEFO et commissions", async ({ page }) => {
  test.setTimeout(300_000);
  const s = randomUUID().slice(0, 8);
  const company = `Atlas Stock ${s}`;
  await signupCompany(page, { email: `stock-${s}@test.ma`, password: "MotDePasse-Stock-2026", company });
  await useUnlimitedPlan(company);

  await page.goto("/customers/new");
  await page.getByLabel("Type de client").selectOption("INDIVIDUAL");
  await page.getByLabel("Raison sociale ou nom").fill("Pharmacie Spécimen");
  await page.getByLabel("Adresse de facturation").fill("3 rue des Orangers");
  await page.getByLabel("Ville de facturation").fill("Rabat");
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByRole("heading", { name: "Pharmacie Spécimen" })).toBeVisible();

  // Produit suivi par lot, minimum 60
  await page.goto("/products/new");
  await page.getByRole("combobox", { name: "Type" }).selectOption("STOCK");
  await page.getByRole("textbox", { name: "Référence" }).fill("GEL-01");
  await page.getByRole("textbox", { name: "Désignation" }).fill("Gel hydroalcoolique");
  await page.getByRole("combobox", { name: "Unité" }).selectOption("UNIT");
  await page.getByRole("combobox", { name: "TVA" }).selectOption("VAT_20");
  await page.getByRole("textbox", { name: "Prix de vente HT (MAD)" }).fill("25");
  await page.getByRole("combobox", { name: "Suivi" }).selectOption("LOT");
  await page.getByRole("textbox", { name: "Stock minimum" }).fill("60");
  await page.getByRole("button", { name: "Créer le produit" }).click();
  await expect(page.getByRole("heading", { name: "Produits" })).toBeVisible();

  // Deux entrepôts, suivi sur le dépôt
  await warehouse(page, "DEP", "Dépôt");
  await warehouse(page, "MAG", "Magasin");
  await page.goto("/inventory");
  await page.getByRole("combobox", { name: "Entrepôt suivi" }).selectOption({ label: "DEP — Dépôt" });
  await page.getByRole("button", { name: "Démarrer le suivi du stock" }).click();
  await expect(page.getByText("Suivi du stock démarré.").first()).toBeVisible();

  // Deux lots entrent au dépôt : L-A (30, expire en mars) et L-B (20, expire en janvier)
  for (const [lot, qty, expiry] of [["L-A", "30", "2027-03-31"], ["L-B", "20", "2027-01-31"]]) {
    await page.getByRole("button", { name: "Entrée en stock" }).click();
    const d = page.getByRole("dialog");
    await d.getByRole("combobox", { name: "Type" }).selectOption("RECEIPT");
    await d.getByRole("combobox", { name: "Entrepôt" }).selectOption({ label: "DEP — Dépôt (principal)" });
    await d.getByRole("combobox", { name: "Produit" }).selectOption({ label: "GEL-01 — Gel hydroalcoolique" });
    await d.getByRole("textbox", { name: "Quantité" }).fill(qty);
    await d.getByRole("textbox", { name: "Numéro de lot" }).fill(lot);
    await d.getByLabel("Date d'expiration").fill(expiry);
    await d.getByRole("textbox", { name: "Coût unitaire HT" }).fill("12");
    await d.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Entrée enregistrée.").first()).toBeVisible();
    await expect(d).toHaveCount(0);
  }
  await expect(page.getByRole("status")).toContainText("1 produit est sous le stock minimum.");
  await expect(page.getByRole("row", { name: /GEL-01/ })).toContainText("Sous le minimum");
  await expectNoRawKeys(page);

  // Transfert de 15 vers le magasin : le lot qui expire en premier (L-B) part
  await page.getByRole("link", { name: "Transferts", exact: true }).click();
  await page.getByRole("link", { name: "Nouveau transfert" }).click();
  await page.getByRole("combobox", { name: "Entrepôt d'arrivée" }).selectOption({ label: "MAG — Magasin" });
  await page.getByRole("combobox", { name: "Produit 1" }).selectOption({ label: "GEL-01 — Gel hydroalcoolique" });
  await page.getByRole("textbox", { name: "Quantité 1" }).fill("15");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Transfert (brouillon)" })).toBeVisible();
  await confirm(page, "Expédier");
  await expect(page.getByRole("heading", { name: /^Transfert TR-\d{4}-00001$/ })).toBeVisible();
  await expect(page.locator("main")).toContainText("L-B");
  await confirm(page, "Réceptionner");
  await expect(page.locator("main")).toContainText("Reçu");
  await expectNoRawKeys(page);
  await page.goto("/inventory?warehouseId=");
  await page.getByRole("link", { name: "MAG", exact: true }).click();
  await expect(page.getByRole("row", { name: /GEL-01/ })).toContainText("15");

  // BL de 10 depuis le dépôt : FEFO proposé L-B 5 puis L-A 5
  await page.goto("/sales/deliveries/new");
  await page.getByLabel("Client").selectOption({ label: "Pharmacie Spécimen (CLI-000001)" });
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Produit — ligne 1").selectOption({ label: "GEL-01 — Gel hydroalcoolique" });
  await page.getByLabel("Quantité — ligne 1").fill("10");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Bon de livraison — brouillon" })).toBeVisible();
  await page.getByRole("button", { name: "Valider" }).first().click();
  const v = page.getByRole("dialog");
  await expect(v.getByRole("textbox", { name: "Quantité du lot L-B" })).toHaveValue("5");
  await expect(v.getByRole("textbox", { name: "Quantité du lot L-A" })).toHaveValue("5");
  await v.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("heading", { name: /^Bon de livraison BL-\d{4}-00001$/ })).toBeVisible();
  const lots = page.getByRole("table").filter({ hasText: "L-A" });
  await expect(lots).toContainText("L-B");
  await expect(lots).toContainText("DEP");
  await expectNoRawKeys(page);

  // Lots : L-A 25 au dépôt, L-B 15 au magasin ; traçabilité de L-B
  await page.goto("/inventory/lots");
  await expect(page.getByRole("row", { name: /L-A/ })).toContainText("DEP : 25");
  await expect(page.getByRole("row", { name: /L-B/ })).toContainText("MAG : 15");
  await page.getByRole("row", { name: /L-B/ }).getByRole("link", { name: "Traçabilité" }).click();
  await expect(page.locator("main")).toContainText("Transfert sortant");
  await expect(page.locator("main")).toContainText("Transfert entrant");
  await expectNoRawKeys(page);

  // Commissions : un taux sans portée est refusé, puis 5 % pour le commercial
  await page.goto("/sales/commissions");
  await page.getByRole("button", { name: "Nouveau taux" }).click();
  const r = page.getByRole("dialog");
  await r.getByRole("textbox", { name: "Taux (%)" }).fill("5");
  await r.getByRole("button", { name: "Enregistrer" }).click();
  await expect(r.getByText("Choisissez un commercial, une famille de produits, ou les deux.")).toBeVisible();
  await r.getByRole("combobox", { name: "Commercial" }).selectOption({ label: "Admin E2E" });
  await r.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Taux enregistré").first()).toBeVisible();
  await expect(page.getByRole("row", { name: /Admin E2E.*Toutes les familles/ })).toContainText("5 %");
  await expectNoRawKeys(page);
});

test("stock avancé : écrans en arabe (RTL) sans clé brute", async ({ page }) => {
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `stock-ar-${s}@test.ma`, password: "MotDePasse-Stock-2026", company: `Atlas Stock AR ${s}` });
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "ar", url: "http://localhost:3100" }]);
  for (const path of ["/inventory", "/inventory/transfers", "/inventory/lots", "/sales/commissions"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expectNoRawKeys(page);
  }
});
