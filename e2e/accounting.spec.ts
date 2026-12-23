import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

// Vague B : saisie manuelle, contre-passation, grand livre, plan comptable, relevé bancaire, états et TVA, sur de vraies pages (erp_test).
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.67.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

async function expectNoRawKeys(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\b(accounting|errors|fiscalYears|tabs)\.[a-zA-Z_]+\b/);
}
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const dmy = today.split("-").reverse().join("/");

test("comptabilité : saisie, contre-passation, grand livre, banque, états et TVA", async ({ page }) => {
  test.setTimeout(240_000);
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `compta-${s}@test.ma`, password: "MotDePasse-Compta-2026", company: `Atlas Compta ${s}` });

  // Saisie d'une écriture équilibrée
  await page.goto("/accounting");
  const tabs = page.getByRole("navigation", { name: "Sous-menu de la comptabilité" });
  await tabs.getByRole("link", { name: "Saisie", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saisie d'une écriture" })).toBeVisible();
  await page.getByRole("textbox", { name: "Libellé de l'écriture" }).fill("Apport en compte courant (spécimen)");
  const accounts = page.getByRole("combobox", { name: "Compte" });
  await accounts.nth(0).fill("5141");
  await page.getByRole("textbox", { name: "Débit" }).nth(0).fill("1000");
  await accounts.nth(1).fill("4463");
  await page.getByRole("textbox", { name: "Crédit" }).nth(1).fill("900");
  await expect(page.getByRole("status").filter({ hasText: "Écart entre débit et crédit" })).toContainText("100.00");
  await expect(page.getByRole("button", { name: "Enregistrer l'écriture" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Crédit" }).nth(1).fill("1000");
  await expect(page.getByText("Écriture équilibrée.")).toBeVisible();
  await expectNoRawKeys(page);
  await page.getByRole("button", { name: "Enregistrer l'écriture" }).click();
  await expect(page.getByRole("heading", { name: "Journal comptable" })).toBeVisible();
  await expect(page.locator("main")).toContainText(/OD-\d{4}-00001/);

  // Contre-passation depuis le journal
  await page.getByRole("button", { name: "Contre-passer" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Contre-passer" }).click();
  await expect(page.locator("main")).toContainText(/OD-\d{4}-00002/);
  await expect(page.locator("main")).toContainText("Contre-passation OD-");

  // Grand livre du compte 5141 : solde progressif revenu à zéro
  await tabs.getByRole("link", { name: "Grand livre", exact: true }).click();
  await page.getByRole("combobox", { name: "Compte" }).fill("5141");
  await page.getByRole("button", { name: "Afficher" }).click();
  await expect(page.locator("main")).toContainText("Banques");
  await expect(page.locator("tfoot")).toContainText("1.000,00 MAD1.000,00 MAD0,00 MAD");
  await expectNoRawKeys(page);

  // Plan comptable CGNC
  await tabs.getByRole("link", { name: "Plan comptable", exact: true }).click();
  await page.getByRole("textbox", { name: "Rechercher" }).fill("capital social");
  await page.getByRole("button", { name: "Filtrer" }).click();
  await expect(page.getByRole("cell", { name: "1111" })).toBeVisible();

  // Lettrage : rien à lettrer pour une entreprise neuve
  await tabs.getByRole("link", { name: "Lettrage", exact: true }).click();
  await expect(page.getByText("Aucune ligne à lettrer")).toBeVisible();
  await expectNoRawKeys(page);

  // Relevé bancaire : une ligne pointée automatiquement avec l'apport
  await tabs.getByRole("link", { name: "Banque", exact: true }).click();
  await page.getByLabel("Fichier du relevé").setInputFiles({
    name: "releve-specimen.csv", mimeType: "text/csv",
    buffer: Buffer.from(`Date;Libellé;Débit;Crédit\n${dmy};VERSEMENT SPECIMEN;;1 000,00\n${dmy};FRAIS TENUE DE COMPTE;15,00;\n`, "utf8"),
  });
  await page.getByRole("textbox", { name: "Solde de fin du relevé" }).fill("985");
  await page.getByRole("button", { name: "Importer" }).click();
  await expect(page.getByRole("heading", { name: "Relevé releve-specimen.csv" })).toBeVisible();
  await expect(page.getByText("Pointée", { exact: true })).toHaveCount(1);
  await expect(page.locator("main")).toContainText("Solde bancaire calculé");
  await expectNoRawKeys(page);

  // États de synthèse : bilan équilibré, mention expert-comptable
  await tabs.getByRole("link", { name: "États de synthèse", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bilan", exact: true })).toBeVisible();
  await expect(page.getByRole("note")).toContainText("expert-comptable");
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await expectNoRawKeys(page);

  // TVA : réglages et calcul de la période
  await page.getByRole("navigation").getByRole("link", { name: "TVA", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Déclaration de TVA" })).toBeVisible();
  await page.getByRole("combobox", { name: "Régime" }).selectOption("MONTHLY");
  await page.getByRole("textbox", { name: "Prorata de déduction (%)" }).fill("150");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Prorata entre 0,01 et 100");
  await page.getByRole("textbox", { name: "Prorata de déduction (%)" }).fill("100");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Réglages TVA enregistrés.").first()).toBeVisible();
  await expect(page.locator("main")).toContainText("TVA collectée");
  await expect(page.locator("main")).toContainText("Crédit à reporter");
  await expectNoRawKeys(page);

  // Arabe : la page TVA s'affiche de droite à gauche, sans clé brute
  await page.goto("/accounting/vat");
  await page.evaluate(() => { document.cookie = "NEXT_LOCALE=ar; path=/"; });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("main")).toContainText("الضريبة المحصلة");
  await expectNoRawKeys(page);
});
