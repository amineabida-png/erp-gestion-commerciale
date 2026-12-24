import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

// Vague D : délais de paiement (loi 69-21, convention jointe ou déclarée), pièces jointes.
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.69.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

const PDF = { name: "convention-specimen.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% convention spécimen\n%%EOF\n") };
async function expectNoRawKeys(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\b(paymentTerms|attachments|customers|suppliers|errors|products)\.[a-zA-Z_]+\b/);
}
async function confirm(page: Page, button: string) {
  await page.getByRole("button", { name: button }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
}

test("délais de paiement : 60 jours, convention déclarée ou scannée puis validée ; pièces jointes", async ({ page }) => {
  test.setTimeout(240_000);
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `delais-${s}@test.ma`, password: "MotDePasse-Delais-2026", company: `Atlas Délais ${s}` });

  // Client à 90 jours : convention exigée, puis déclarée sous responsabilité
  await page.goto("/customers/new");
  await page.getByLabel("Type de client").selectOption("INDIVIDUAL");
  await page.getByLabel("Raison sociale ou nom").fill("Client Spécimen");
  await page.getByLabel("Ville de facturation").fill("Rabat");
  await page.getByLabel("Délai de paiement (jours)").fill("150");
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByText("120 jours au plus (loi 69-21).")).toBeVisible();
  await page.getByLabel("Délai de paiement (jours)").fill("90");
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByText("Au-delà de 60 jours, indiquez la convention : jointe ou déclarée.").first()).toBeVisible();
  await page.getByLabel("Je n'ai pas de scan : je déclare la convention moi-même.").check();
  await page.getByLabel(/Je certifie qu'une convention écrite prévoit un délai de 90 jours/).check();
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByRole("heading", { name: "Client Spécimen" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main")).toContainText("Convention déclarée sous responsabilité");
  await expect(page.locator("main")).toContainText("Déclarée par Admin E2E");
  await expectNoRawKeys(page);

  // Fournisseur à 120 jours : convention scannée, 60 jours en attendant, puis validée
  await page.goto("/purchases/suppliers/new");
  await page.getByRole("textbox", { name: "Raison sociale", exact: true }).fill("Fournisseur Spécimen");
  await page.getByRole("textbox", { name: "Délai de paiement (jours)", exact: true }).fill("120");
  await page.getByLabel(/Joindre la convention scannée/).check();
  await page.locator("input[name=conventionFile]").setInputFiles(PDF);
  await page.getByRole("button", { name: "Créer le fournisseur" }).click();
  await expect(page.getByRole("heading", { name: "Fournisseur Spécimen" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main")).toContainText("Convention à vérifier");
  await expect(page.locator("main")).toContainText("Échéances calculées à 60 jours tant que la convention n'est pas validée.");
  await expect(page.getByRole("link", { name: "convention-specimen.pdf" })).toBeVisible();
  await confirm(page, "Valider la convention");
  await expect(page.locator("main")).toContainText("Convention validée");
  await expect(page.locator("main")).toContainText("Décision de Admin E2E");
  const href = await page.getByRole("link", { name: "convention-specimen.pdf" }).getAttribute("href");
  const file = await page.request.get(href!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");
  // La convention ne se retire pas tant que la fiche s'appuie dessus.
  await confirm(page, "Retirer");
  await expect(page.getByText("Cette pièce est la convention de délai de paiement de la fiche").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expectNoRawKeys(page);

  // Pièce jointe sur la fiche client : fichier non reconnu refusé, puis PDF accepté et retiré
  await page.goto("/customers");
  await page.getByRole("link", { name: "Client Spécimen" }).first().click();
  await page.getByRole("button", { name: "Joindre un fichier" }).click();
  await page.getByRole("dialog").locator("input[name=file]").setInputFiles({ name: "virus.pdf", mimeType: "application/pdf", buffer: Buffer.from("MZ pas un PDF") });
  await page.getByRole("dialog").getByRole("button", { name: "Joindre" }).click();
  await expect(page.getByRole("dialog").getByText("Format refusé : PDF, PNG ou JPEG seulement.")).toBeVisible();
  await page.getByRole("dialog").locator("input[name=file]").setInputFiles({ ...PDF, name: "bon-de-commande.pdf" });
  await page.getByRole("dialog").getByRole("button", { name: "Joindre" }).click();
  await expect(page.getByRole("link", { name: "bon-de-commande.pdf" })).toBeVisible();
  await confirm(page, "Retirer");
  await expect(page.getByText("Fichier retiré").first()).toBeVisible();
  await expect(page.getByText("Aucune pièce jointe.")).toBeVisible();
});
