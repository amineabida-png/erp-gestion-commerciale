import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

// Loi 69-21 complète (BO n° 7204 du 15/06/2023) : paramètres, établissement public, facturation périodique, départ du
// délai sur la facture, litige, déclaration trimestrielle (fr et ar).
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.70.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

async function expectNoRawKeys(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\b(paymentTerms|paymentLaw|customers|suppliers|errors|reports|sales|taxes)\.[a-zA-Z_]+\b/);
}
async function confirm(page: Page, button: string) {
  await page.getByRole("button", { name: button }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
}

test("loi 69-21 : chiffre d'affaires, établissement public, date de livraison, litige et déclaration", async ({ page }) => {
  test.setTimeout(240_000);
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `loi6921-${s}@test.ma`, password: "MotDePasse-Loi6921-2026", company: `Atlas Délais ${s}` });

  // Paramètres : identifiants de facturation et chiffre d'affaires
  await page.goto("/settings/company");
  await page.getByLabel("Identifiant fiscal (IF)").fill("12345678");
  await page.getByLabel("Taxe professionnelle (TP)").fill("25789654");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Enregistré").first()).toBeVisible();
  await expect(page.getByText(/Chiffre d'affaires non renseigné/)).toBeVisible();
  await page.getByLabel("Chiffre d'affaires annuel HT (DH)").fill("30000000");
  await page.getByLabel("Année du chiffre d'affaires").fill("2025");
  await page.getByRole("button", { name: "Enregistrer les délais" }).click();
  await expect(page.getByText(/Entreprise soumise : amende/)).toBeVisible();
  await expectNoRawKeys(page);

  // Client établissement public
  await page.goto("/customers/new");
  await page.getByLabel("Type de client").selectOption("INDIVIDUAL");
  await page.getByLabel("Raison sociale ou nom").fill("Commune spécimen");
  await page.getByLabel("Adresse de facturation").fill("1 place spécimen");
  await page.getByLabel("Ville de facturation").fill("Rabat");
  await page.getByLabel("Délai de paiement (jours)").fill("60");
  await page.getByLabel(/Établissement public/).check();
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByRole("heading", { name: "Commune spécimen" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main")).toContainText("Établissement public : délai compté à partir du constat du service fait.");

  // Facture avec date de livraison, validée : carte de la loi, constat du service fait, litige
  await page.goto("/sales/invoices/new");
  await page.getByLabel("Client").selectOption({ label: "Commune spécimen (CLI-000001)" });
  await page.locator("input#deliveryDate").fill("2026-11-05");
  await page.getByLabel("Mode de paiement").selectOption("VIREMENT");
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Désignation — ligne 1").fill("Étude spécimen");
  await page.getByLabel("Unité — ligne 1").selectOption("HOUR");
  await page.getByLabel("Quantité — ligne 1").fill("2");
  await page.getByLabel("Prix unitaire HT — ligne 1").fill("500");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Facture — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture FA-/ })).toBeVisible();
  await expect(page.getByText("Délai de paiement (loi 69-21)")).toBeVisible();
  await expect(page.locator("main")).toContainText("2026-11-05");
  await expect(page.getByText(/échéance provisoire/)).toBeVisible();
  await page.locator("input[name=serviceVerifiedAt]").fill("2026-12-01");
  await page.getByRole("button", { name: "Enregistrer le constat" }).click();
  await expect(page.locator("main")).toContainText("2027-01-30");
  await page.getByRole("button", { name: "Marquer en litige devant le tribunal" }).click();
  await expect(page.getByText("En litige devant le tribunal", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retirer le litige" })).toBeVisible();
  await expectNoRawKeys(page);

  // Fournisseur à facturation périodique
  await page.goto("/purchases/suppliers/new");
  await page.getByRole("textbox", { name: "Raison sociale", exact: true }).fill("Fournisseur périodique spécimen");
  await page.getByLabel(/Facturation périodique/).check();
  await page.getByRole("button", { name: "Créer le fournisseur" }).click();
  await expect(page.getByRole("heading", { name: "Fournisseur périodique spécimen" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main")).toContainText("Facturation périodique : délai compté à partir du 1er jour du mois suivant.");

  // Déclaration trimestrielle
  await page.goto("/reports/payment-delays");
  await expect(page.getByRole("heading", { name: "Déclaration des délais de paiement" })).toBeVisible();
  await expect(page.getByText("Aucune facture fournisseur en retard sur ce trimestre")).toBeVisible();
  await expect(page.locator("main")).toContainText("expert-comptable ou un comptable agréé");
  await expectNoRawKeys(page);
  const xlsx = await page.request.get("/reports/export?kind=delays&year=2026&quarter=4&format=xlsx");
  expect(xlsx.status()).toBe(200);

  // En arabe
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "ar", url: "http://localhost:3100" }]);
  await page.goto("/reports/payment-delays");
  await expect(page.getByRole("heading", { name: "التصريح بآجال الأداء" })).toBeVisible();
  await expectNoRawKeys(page);
  await page.goto("/settings/company");
  await expect(page.getByText("آجال الأداء (القانون 69.21)")).toBeVisible();
  await expectNoRawKeys(page);
});
