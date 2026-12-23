import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

// Vague A : fournisseur → commande → réception (entrée en stock) → facture fournisseur → paiement, puis dépense, sur de vraies pages (erp_test).
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.66.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

async function expectNoRawKeys(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\b(purchases|suppliers|supplierPayments|expenses|sales|payments|accounting|errors|units)\.[a-zA-Z_]+\b/);
}
async function confirm(page: Page, button: string) {
  await page.getByRole("button", { name: button }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
}

test("achats : fournisseur → commande → réception → facture → paiement, et dépense", async ({ page }) => {
  test.setTimeout(240_000);
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `achats-${s}@test.ma`, password: "MotDePasse-Achats-2026", company: `Atlas Achats ${s}` });

  // Produit stocké et suivi du stock
  await page.goto("/products/new");
  await page.getByRole("combobox", { name: "Type" }).selectOption("STOCK");
  await page.getByRole("textbox", { name: "Référence" }).fill("CIM-01");
  await page.getByRole("textbox", { name: "Désignation" }).fill("Ciment 50 kg");
  await page.getByRole("combobox", { name: "Unité" }).selectOption("UNIT");
  await page.getByRole("combobox", { name: "TVA" }).selectOption("VAT_20");
  await page.getByRole("textbox", { name: "Prix de vente HT (MAD)" }).fill("90");
  await page.getByRole("button", { name: "Créer le produit" }).click();
  await expect(page.getByRole("heading", { name: "Produits" })).toBeVisible();
  await page.goto("/settings/warehouses");
  await page.getByRole("button", { name: "Nouvel entrepôt" }).first().click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Code" }).fill("DEP");
  await page.getByRole("dialog").getByRole("textbox", { name: "Nom" }).fill("Dépôt");
  await page.getByRole("dialog").getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: "Dépôt" })).toBeVisible();
  await page.goto("/inventory");
  await page.getByRole("button", { name: "Démarrer le suivi du stock" }).click();
  await expect(page.getByText("Suivi du stock démarré.").first()).toBeVisible();

  // Fournisseur : RIB contrôlé (24 chiffres), code automatique
  await page.getByRole("link", { name: "Fournisseurs", exact: true }).click();
  await page.getByRole("link", { name: "Nouveau fournisseur" }).click();
  await page.getByRole("textbox", { name: "Raison sociale", exact: true }).fill("Cimenterie Spécimen");
  await page.getByRole("textbox", { name: "Banque", exact: true }).fill("Banque Exemple");
  await page.getByRole("textbox", { name: "RIB", exact: true }).fill("123");
  await page.getByRole("textbox", { name: "Délai de paiement (jours)", exact: true }).fill("60");
  await page.getByRole("button", { name: "Créer le fournisseur" }).click();
  await expect(page.getByText("24 chiffres").first()).toBeVisible();
  await page.getByRole("textbox", { name: "RIB", exact: true }).fill("011 780 0000123456789012 34");
  await page.getByRole("button", { name: "Créer le fournisseur" }).click();
  await expect(page.getByRole("heading", { name: "Cimenterie Spécimen" })).toBeVisible();
  await expect(page.locator("main")).toContainText("FRS-000001");
  await expect(page.locator("main")).toContainText("011780000012345678901234");
  await expectNoRawKeys(page);

  // Commande fournisseur : 10 × 60 HT, TVA 20 %
  await page.getByRole("link", { name: "Commandes fournisseurs" }).click();
  await page.getByRole("link", { name: "Nouvelle commande" }).click();
  await page.getByRole("combobox", { name: "Fournisseur", exact: true }).selectOption({ label: "Cimenterie Spécimen (FRS-000001)" });
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByRole("combobox", { name: "Produit — ligne 1", exact: true }).selectOption({ label: "CIM-01 — Ciment 50 kg" });
  await page.getByRole("textbox", { name: "Quantité — ligne 1", exact: true }).fill("10");
  await page.getByRole("textbox", { name: "Coût unitaire HT — ligne 1", exact: true }).fill("60");
  await expect(page.locator("dl").last()).toContainText("720,00");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Bon de commande fournisseur — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Bon de commande fournisseur CF-\d{4}-00001$/ })).toBeVisible();
  await expectNoRawKeys(page);
  const orderUrl = page.url();
  await page.goto(new URL(orderUrl).pathname.replace("/purchases/", "/print/purchases/") + "?lang=fr");
  await expect(page.locator("main")).toContainText("Cimenterie Spécimen");
  await expect(page.locator("main")).toContainText("Signature et cachet de l'acheteur");
  await page.goto(orderUrl);

  // Réception partielle (6 sur 10) : entrée en stock
  await page.getByRole("button", { name: "Créer la réception" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Quantité — Ciment 50 kg", exact: true }).fill("6");
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Bon de réception — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Bon de réception BR-\d{4}-00001$/ })).toBeVisible();
  await page.goto("/inventory");
  await expect(page.getByRole("row", { name: /Ciment 50 kg/ })).toContainText("360,00"); // 6 × 60 au coût d'achat

  // Facture fournisseur depuis la réception : numéro du fournisseur obligatoire
  await page.goBack();
  await page.getByRole("button", { name: "Créer la facture fournisseur" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Facture fournisseur — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByText("Saisissez le numéro de la facture du fournisseur.").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("textbox", { name: "N° de la facture du fournisseur", exact: true }).fill("FA-2026-778");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByText("Brouillon enregistré").first()).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture fournisseur FF-\d{4}-00001$/ })).toBeVisible();
  await expect(page.locator("main")).toContainText("432,00"); // 6 × 60 = 360 HT + 72 TVA
  await expectNoRawKeys(page);

  // Paiement par virement du reste dû
  await page.getByRole("link", { name: "Enregistrer un paiement" }).click();
  await expect(page.getByRole("heading", { name: "Nouveau paiement" })).toBeVisible();
  await page.getByRole("textbox", { name: "Référence du virement", exact: true }).fill("VIR-0001");
  await page.getByRole("button", { name: "Enregistrer le paiement" }).click();
  await expect(page.getByRole("heading", { name: /^Paiement RF-\d{4}-00001$/ })).toBeVisible();
  await expect(page.locator("main")).toContainText("432,00");
  await expectNoRawKeys(page);

  // Dépense : électricité par virement, TVA récupérable
  await page.getByRole("link", { name: "Dépenses", exact: true }).click();
  await page.getByRole("link", { name: "Nouvelle dépense" }).click();
  await expect(page.getByRole("heading", { name: "Nouvelle dépense" })).toBeVisible();
  await page.getByRole("combobox", { name: "Catégorie", exact: true }).selectOption("ELECTRICITY_WATER");
  await expect(page.getByText("Compte de charge : 6125")).toBeVisible();
  await page.getByRole("textbox", { name: "Libellé", exact: true }).fill("Facture électricité novembre");
  await page.getByRole("textbox", { name: "Montant HT", exact: true }).fill("1000");
  await expect(page.locator("dl").last()).toContainText("1.200,00");
  await page.getByRole("textbox", { name: "Référence du virement", exact: true }).fill("VIR-0002");
  await page.getByRole("button", { name: "Enregistrer la dépense" }).click();
  await expect(page.getByRole("heading", { name: /^Dépense DE-\d{4}-00001$/ })).toBeVisible();
  await expect(page.locator("main")).toContainText("1.200,00");
  await expectNoRawKeys(page);

  // Écritures : journal des achats et journal de banque
  await page.goto("/accounting?journal=HA");
  await expect(page.locator("main")).toContainText("Facture fournisseur FF-");
  await expect(page.locator("main")).toContainText("Achats");
  await expectNoRawKeys(page);
});

test("achats : écrans en arabe (RTL) sans clé brute", async ({ page }) => {
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `achats-ar-${s}@test.ma`, password: "MotDePasse-Achats-2026", company: `Atlas Achats AR ${s}` });
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "ar", url: "http://localhost:3100" }]);
  for (const path of ["/purchases/suppliers", "/purchases/suppliers/new", "/purchases/requests", "/purchases/orders/new", "/purchases/receipts", "/purchases/invoices", "/purchases/credit-notes", "/purchases/payments", "/purchases/payments/new", "/expenses", "/expenses/new"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expectNoRawKeys(page);
  }
});
