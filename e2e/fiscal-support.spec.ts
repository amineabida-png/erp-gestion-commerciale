import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { signupCompany } from "./helpers/signup";
import { E2E_SUPER_ADMIN } from "./helpers/super-admin";

const suffix = randomUUID().slice(0, 8);
const owner = { email: `fisc-${suffix}@test.ma`, password: "MotDePasse-Fisc-2026", company: `Fisc E2E ${suffix}` };
const STATE = path.join("test-results", `fisc-owner-${suffix}.json`);
const ip = () => ({ "x-forwarded-for": `192.0.2.${Math.floor(Math.random() * 200) + 1}` });

test.describe.configure({ mode: "serial" });

test("le client voit les taxes en vigueur avec le bandeau « non validés » et ne peut pas ouvrir /admin", async ({ page }) => {
  await signupCompany(page, owner);
  await page.context().storageState({ path: STATE });
  await page.goto("/settings/taxes");
  await expect(page.getByText("Taux non validés par un expert — à vérifier")).toBeVisible();
  await expect(page.getByRole("cell", { name: "TVA 20 %" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "TVA 10 %" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "ICE du client" })).toBeVisible();
  const res = await page.goto("/admin");
  expect(res!.status()).toBe(404);
});

test("accès support : autorisation du client, session en lecture seule tracée, révocation immédiate", async ({ browser }) => {
  const client = await (await browser.newContext({ storageState: STATE })).newPage();
  await client.goto("/settings/support");
  await expect(client.getByText("Aucune autorisation accordée.")).toBeVisible();
  await client.getByRole("button", { name: "Autoriser" }).click();
  await expect(client.getByText("Active", { exact: true })).toBeVisible();

  // Super Admin
  const sa = await (await browser.newContext({ extraHTTPHeaders: ip() })).newPage();
  await sa.goto("/login");
  await sa.getByLabel("Adresse email").fill(E2E_SUPER_ADMIN.email);
  await sa.getByLabel("Mot de passe").fill(E2E_SUPER_ADMIN.password);
  await sa.getByRole("button", { name: "Se connecter" }).click();
  await expect(sa.getByRole("link", { name: "Espace Super Admin" })).toBeVisible();
  await sa.getByRole("link", { name: "Espace Super Admin" }).click();
  await sa.getByRole("link", { name: "Sessions support" }).first().click();
  const row = sa.getByRole("row", { name: new RegExp(owner.company) });
  await row.getByRole("button", { name: "Ouvrir une session support" }).click();

  await expect(sa.getByTestId("support-banner")).toContainText(`Session support — ${owner.company}`);
  await expect(sa.getByTestId("company-name")).toHaveText(owner.company);
  await sa.goto("/settings/branches");
  await expect(sa.getByRole("heading", { name: "Agences", level: 1 })).toBeVisible();
  await expect(sa.getByRole("button", { name: "Nouvelle agence" })).toHaveCount(0);

  // Le client voit les accès du support dans son journal
  await client.goto("/settings/audit");
  await expect(client.getByText("support.session_start")).toBeVisible();
  await expect(client.getByText("support.read").first()).toBeVisible();

  // Révocation : la requête suivante du support est refusée
  await client.goto("/settings/support");
  await client.getByRole("button", { name: "Révoquer" }).click();
  await client.getByRole("dialog").getByRole("button", { name: "Confirmer" }).click();
  await expect(client.getByText("Révoquée", { exact: true })).toBeVisible();
  await sa.goto("/settings/branches");
  await expect(sa).toHaveURL(/\/select-company$/);
});

test("Super Admin : une règle ne se valide pas sans source, puis se valide avec", async ({ browser }) => {
  const sa = await (await browser.newContext({ extraHTTPHeaders: ip() })).newPage();
  await sa.goto("/login");
  await sa.getByLabel("Adresse email").fill(E2E_SUPER_ADMIN.email);
  await sa.getByLabel("Mot de passe").fill(E2E_SUPER_ADMIN.password);
  await sa.getByRole("button", { name: "Se connecter" }).click();
  await expect(sa.getByRole("link", { name: "Espace Super Admin" })).toBeVisible();
  await sa.goto("/admin/fiscal");
  const row = sa.getByRole("row", { name: /TVA 10 %/ });
  await row.getByRole("button", { name: "Valider" }).click();
  const dlg = sa.getByRole("dialog");
  await dlg.getByLabel("Référence du texte").fill("CGI 2026, art. 99");
  await dlg.getByLabel("Validé par").fill("Expert E2E");
  await dlg.getByRole("button", { name: "Valider" }).click();
  await expect(dlg.getByText("Indiquez l'adresse https de la source officielle.")).toBeVisible();
  await dlg.getByLabel("Adresse de la source officielle").fill("https://www.tax.gov.ma/");
  await dlg.getByRole("button", { name: "Valider" }).click();
  await expect(row.getByText("Expert E2E")).toBeVisible();
  await expect(row.getByRole("button", { name: "Valider" })).toHaveCount(0);
});
