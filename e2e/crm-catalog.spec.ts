import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

// Phase 3 lot A : clients et catalogue, sur de vraies pages et une vraie base (erp_test).
const newOwner = () => {
  const s = randomUUID().slice(0, 8);
  return { email: `crm-${s}@test.ma`, password: "MotDePasse-Crm-2026", company: `Atlas Crm ${s}` };
};

// Signup is limited to 5 per hour and per IP: each test signs up from its own test address.
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.64.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

/** Fails when a raw translation key (e.g. "customers.title") is rendered instead of a text. */
async function expectNoRawKeys(page: Page, namespaces: string[]) {
  const text = await page.locator("main").innerText();
  for (const ns of namespaces) expect(text).not.toMatch(new RegExp(`\\b${ns}\\.[a-zA-Z_]+\\b`));
}

test("clients : création société, recherche, fiche, contact, archivage", async ({ page }) => {
  test.setTimeout(120_000);
  await signupCompany(page, newOwner());

  await page.getByRole("navigation").getByRole("link", { name: "Clients", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Clients" })).toBeVisible();
  await page.getByRole("link", { name: "Nouveau client" }).click();

  await page.getByLabel("Type de client").selectOption("COMPANY");
  await page.getByLabel("Raison sociale ou nom").fill("Atlas Négoce");
  await page.getByLabel("ICE").fill("001523456000078");
  await page.getByLabel("Ville de facturation").fill("Casablanca");
  await page.getByLabel("Délai de paiement (jours)").fill("30");
  await page.getByRole("button", { name: "Créer le client" }).click();

  // Fiche du client
  await expect(page.getByRole("heading", { name: "Atlas Négoce" })).toBeVisible();
  await expect(page.getByText("CLI-000001")).toBeVisible();
  await expect(page.getByText("001523456000078")).toBeVisible();

  // Contact
  await page.getByRole("button", { name: "Ajouter un contact" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nom du contact").fill("Samira Alaoui");
  await dialog.getByLabel("Fonction").fill("Acheteuse");
  await dialog.getByRole("button", { name: "Ajouter" }).click();
  await expect(page.getByRole("cell", { name: "Samira Alaoui" })).toBeVisible();

  // Liste et recherche
  await page.getByRole("link", { name: "Clients" }).first().click();
  await page.getByLabel("Rechercher un client").fill("atlas");
  await page.getByRole("button", { name: "Rechercher" }).click();
  await expect(page.getByRole("row")).toHaveCount(2); // en-tête + 1 client
  await page.getByRole("link", { name: "Atlas Négoce" }).click();

  // Archivage
  await page.getByRole("button", { name: "Archiver" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archiver" }).click();
  await expect(page.getByText("Archivé", { exact: true })).toBeVisible();
  await page.goto("/customers");
  await expect(page.getByText("Aucun client")).toBeVisible();
  await page.goto("/customers?status=archived");
  await expect(page.getByRole("link", { name: "Atlas Négoce" })).toBeVisible();
});

test("clients : société sans ICE refusée avec le message du champ", async ({ page }) => {
  await signupCompany(page, newOwner());
  await page.goto("/customers/new");
  await page.getByLabel("Raison sociale ou nom").fill("Sans ICE");
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByText("L'ICE est obligatoire pour une société.")).toBeVisible();
});

test("clients : page en arabe en RTL sans clé de traduction brute", async ({ page }) => {
  await signupCompany(page, newOwner());
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "ar", url: "http://localhost:3100" }]);
  await page.goto("/customers/new");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expectNoRawKeys(page, ["customers", "common"]);
  await page.goto("/customers");
  await expectNoRawKeys(page, ["customers", "common"]);
});

test("produits : catégorie, produit stocké, service, recherche, archivage", async ({ page }) => {
  test.setTimeout(120_000);
  await signupCompany(page, newOwner());

  // Catégorie
  await page.getByRole("link", { name: "Catégories" }).click();
  await page.getByRole("button", { name: "Nouvelle catégorie" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Code").fill("QUINC");
  await dialog.getByLabel("Nom").fill("Quincaillerie");
  await dialog.getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: "Quincaillerie" })).toBeVisible();

  // Produit stocké
  await page.getByRole("link", { name: "Produits", exact: true }).click();
  await expect(page.getByText("Catalogue des produits stockés et des services")).toBeVisible();
  await page.getByRole("link", { name: "Nouveau produit" }).click();
  await page.getByLabel("Type", { exact: true }).selectOption("STOCK");
  await page.getByLabel("Référence").fill("VIS-4X40");
  await page.getByLabel("Désignation").fill("Vis 4x40");
  await page.getByLabel("Catégorie").selectOption({ label: "QUINC — Quincaillerie" });
  await page.getByLabel("Unité").selectOption("UNIT");
  await page.getByLabel("TVA").selectOption("VAT_20");
  await page.getByLabel("Prix de vente HT (MAD)").fill("1,50");
  await page.getByLabel("Prix d'achat HT (MAD)").fill("0,80");
  await page.getByRole("button", { name: "Créer le produit" }).click();
  await expect(page.getByRole("heading", { name: "Produits" })).toBeVisible();

  // Service
  await page.getByRole("link", { name: "Nouveau produit" }).click();
  await page.getByLabel("Type", { exact: true }).selectOption("SERVICE");
  await page.getByLabel("Référence").fill("POSE");
  await page.getByLabel("Désignation").fill("Pose");
  await page.getByLabel("Unité").selectOption("HOUR");
  await page.getByLabel("TVA").selectOption("VAT_20");
  await page.getByLabel("Prix de vente HT (MAD)").fill("150");
  await page.getByRole("button", { name: "Créer le produit" }).click();
  await expect(page.getByRole("link", { name: "Pose" })).toBeVisible();

  // Recherche
  await page.getByLabel("Rechercher un produit").fill("vis");
  await page.getByRole("button", { name: "Rechercher" }).click();
  await expect(page.getByRole("row")).toHaveCount(2);
  const row = page.getByRole("row").nth(1);
  await expect(row).toContainText("VIS-4X40");
  await expect(row).toContainText("1,50");
  await expect(row).toContainText("Quincaillerie");

  // Archivage du service
  await page.goto("/products");
  await page.getByRole("link", { name: "Pose" }).click();
  await page.getByRole("button", { name: "Archiver" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Archiver" }).click();
  await expect(page.getByText("Archivé", { exact: true })).toBeVisible();
  await page.goto("/products");
  await expect(page.getByRole("link", { name: "Pose" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Vis 4x40" })).toBeVisible();
});

test("produits : pages en arabe en RTL sans clé de traduction brute", async ({ page }) => {
  await signupCompany(page, newOwner());
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "ar", url: "http://localhost:3100" }]);
  for (const path of ["/products", "/products/new", "/products/categories"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expectNoRawKeys(page, ["products", "categories", "units", "common"]);
  }
});
