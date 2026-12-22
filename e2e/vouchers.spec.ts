import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { E2E_SUPER_ADMIN } from "./helpers/super-admin";
import { ensureStarterPlan } from "./helpers/seed";

const suffix = randomUUID().slice(0, 8);
const client = { company: `Bon Pour E2E ${suffix}`, email: `bonpour-${suffix}@test.ma`, password: "MotDePasse-BonPour-2026" };
test.beforeAll(ensureStarterPlan);

const ip = () => ({ "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}` });

test("Super Admin : crée un compte avec bon pour, valide le paiement ; le client active son compte et voit son abonnement", async ({ browser }) => {
  test.setTimeout(180_000);
  const sa = await (await browser.newContext({ extraHTTPHeaders: ip() })).newPage();
  await sa.goto("/login");
  await sa.getByLabel("Adresse email").fill(E2E_SUPER_ADMIN.email);
  await sa.getByLabel("Mot de passe").fill(E2E_SUPER_ADMIN.password);
  await sa.getByRole("button", { name: "Se connecter" }).click();
  await expect(sa.getByRole("link", { name: "Espace Super Admin" })).toBeVisible();
  await sa.goto("/admin/tenants");

  // Création du compte sur la formule annuelle, en essai, avec son bon pour.
  await sa.getByRole("button", { name: "Créer un compte" }).click();
  const dlg = sa.getByRole("dialog");
  await dlg.getByLabel("Raison sociale").fill(client.company);
  await dlg.getByLabel("ICE").fill("001525362000088");
  await dlg.getByLabel("Ville").fill("Tanger");
  await dlg.getByLabel("Nom du responsable").fill("Salma Cliente");
  await dlg.getByLabel("Email du responsable").fill(client.email);
  await dlg.getByRole("combobox", { name: "Formule" }).selectOption("E2E_ANNUELLE");
  await expect(dlg.getByLabel("Créer aussi le bon pour de la formule")).toBeChecked();
  await dlg.getByRole("button", { name: "Créer le compte" }).click();
  const link = dlg.getByLabel("Lien d'activation");
  await expect(link).toHaveValue(/\/invitation\//);
  const inviteUrl = await link.inputValue();
  await sa.keyboard.press("Escape");

  // Le bon pour : raison, client, montant ; page imprimable.
  await sa.goto("/admin/vouchers");
  const row = sa.getByRole("row", { name: new RegExp(client.company) });
  await expect(row).toContainText("À payer");
  await expect(row).toContainText("990,00");
  await row.getByRole("link", { name: "Imprimer" }).click();
  await expect(sa.getByRole("heading", { name: "BON POUR" })).toBeVisible();
  await expect(sa.getByText("ERP GESTION COMMERCIALE MAROC")).toBeVisible();
  await expect(sa.getByText(client.company)).toBeVisible();
  await sa.getByRole("link", { name: "Retour aux bons pour" }).click();

  // Validation du paiement reçu par Wafacash.
  await sa.getByRole("row", { name: new RegExp(client.company) }).getByRole("button", { name: "Valider le paiement" }).click();
  const pay = sa.getByRole("dialog");
  await pay.getByLabel("Mode de paiement").selectOption("WAFACASH");
  await pay.getByLabel("Référence").fill("WC-E2E-1");
  await pay.getByRole("button", { name: "Valider le paiement" }).click();
  await expect(sa.getByRole("row", { name: new RegExp(client.company) })).toContainText("Payé");

  // Le client choisit son mot de passe avec le lien, puis voit sa formule active et son bon payé.
  const c = await (await browser.newContext({ extraHTTPHeaders: ip() })).newPage();
  await c.goto(inviteUrl);
  await c.getByLabel("Votre nom complet").fill("Salma Cliente");
  await c.getByLabel("Mot de passe").fill(client.password);
  await c.getByRole("button", { name: "Accepter l'invitation" }).click();
  await expect(c.getByText("Invitation acceptée")).toBeVisible();
  await c.goto("/login");
  await c.getByLabel("Adresse email").fill(client.email);
  await c.getByLabel("Mot de passe").fill(client.password);
  await c.getByRole("button", { name: "Se connecter" }).click();
  await expect(c.getByTestId("company-name")).toHaveText(client.company);
  await c.goto("/settings/subscription");
  await expect(c.getByRole("heading", { name: /Annuelle E2E/ })).toBeVisible();
  await expect(c.getByText("Payé jusqu'au")).toBeVisible();
  await expect(c.getByRole("row", { name: /ERP GESTION COMMERCIALE MAROC/ })).toContainText("Payé");
});
