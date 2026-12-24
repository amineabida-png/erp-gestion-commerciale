import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

// Phase 4 : point de vente (vente au comptoir, ticket 80 mm, annulation, facture sur demande, mode hors connexion).
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.66.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

const YEAR = new Date().getFullYear();

/** Company with seller identifiers, a customer, a 100 DH HT product with a barcode and stock, and an open register C1. */
async function setup(page: Page, opts: { offline?: boolean } = {}) {
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `pos-${s}@test.ma`, password: "MotDePasse-Caisse-2026", company: `Bazar Atlas ${s}` });
  await page.goto("/settings/company");
  await page.getByLabel("Identifiant fiscal (IF)").fill("12345678");
  await page.getByLabel("Taxe professionnelle (TP)").fill("25789654");
  await page.getByLabel("Message de fin du ticket de caisse").fill("À bientôt au Bazar Atlas");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Enregistré").first()).toBeVisible();
  await page.goto("/customers/new");
  await page.getByLabel("Type de client").selectOption("INDIVIDUAL");
  await page.getByLabel("Raison sociale ou nom").fill("Client Comptoir");
  await page.getByLabel("Adresse de facturation").fill("3 rue Allal Ben Abdellah");
  await page.getByLabel("Ville de facturation").fill("Rabat");
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByRole("heading", { name: "Client Comptoir" })).toBeVisible();
  await page.goto("/settings/warehouses");
  await page.getByRole("button", { name: "Nouvel entrepôt" }).first().click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Code" }).fill("MAG");
  await page.getByRole("dialog").getByRole("textbox", { name: "Nom" }).fill("Magasin");
  await page.getByRole("dialog").getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: "Magasin" })).toBeVisible();
  await page.goto("/products/new");
  await page.getByRole("combobox", { name: "Type" }).selectOption("STOCK");
  await page.getByRole("textbox", { name: "Référence" }).fill("STY-01");
  await page.getByRole("textbox", { name: "Désignation" }).fill("Stylo bleu");
  await page.getByRole("textbox", { name: "Code-barres" }).fill("6111000000017");
  await page.getByRole("combobox", { name: "Unité" }).selectOption("UNIT");
  await page.getByRole("combobox", { name: "TVA" }).selectOption("VAT_20");
  await page.getByRole("textbox", { name: "Prix de vente HT (MAD)" }).fill("100");
  await page.getByRole("button", { name: "Créer le produit" }).click();
  await expect(page.getByRole("heading", { name: "Produits" })).toBeVisible();
  await page.goto("/inventory");
  await page.getByRole("button", { name: "Démarrer le suivi du stock" }).click();
  await expect(page.getByText("Suivi du stock démarré.").first()).toBeVisible();
  await page.getByRole("button", { name: "Entrée en stock" }).click();
  const d = page.getByRole("dialog");
  await d.getByRole("combobox", { name: "Type" }).selectOption("OPENING");
  await d.getByRole("combobox", { name: "Produit" }).selectOption({ label: "STY-01 — Stylo bleu" });
  await d.getByRole("textbox", { name: "Quantité" }).fill("10");
  await d.getByRole("textbox", { name: /Coût unitaire/ }).fill("60");
  await d.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("cell", { name: "Stylo bleu" })).toBeVisible();
  await page.goto("/cash");
  await page.getByRole("button", { name: "Nouvelle caisse" }).click();
  await page.getByRole("dialog").getByLabel("Code").fill("C1");
  await page.getByRole("dialog").getByLabel("Nom").fill("Comptoir");
  await page.getByRole("dialog").getByRole("button", { name: "Créer" }).click();
  await expect(page.getByText("Caisse créée.").first()).toBeVisible();
  if (opts.offline) {
    await page.getByRole("button", { name: "Modifier" }).click();
    await page.getByRole("dialog").getByLabel("Autoriser la vente hors connexion").check();
    await page.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Vente hors connexion autorisée")).toBeVisible();
  }
  await page.getByRole("button", { name: "Ouvrir la caisse" }).click();
  await page.getByRole("dialog").getByLabel("Fond de caisse").fill("100");
  await page.getByRole("dialog").getByRole("button", { name: "Ouvrir la caisse" }).click();
  await expect(page.getByRole("link", { name: "Gérer la session" })).toBeVisible();
}

async function scan(page: Page, code: string) {
  const field = page.getByRole("textbox", { name: "Code-barres ou recherche" });
  await field.fill(code);
  await field.press("Enter");
}

test("vente au comptoir en ligne : scan, espèces, rendu, ticket, facture, annulation", async ({ page }) => {
  test.setTimeout(300_000);
  await setup(page);
  await page.goto("/pos");
  await expect(page.getByRole("heading", { name: "Point de vente" })).toBeVisible();
  await page.getByRole("button", { name: /C1 — Comptoir/ }).click();
  await scan(page, "6111000000017");
  await scan(page, "6111000000017");
  await expect(page.getByLabel("Quantité — Stylo bleu")).toHaveValue("2");
  await expect(page.getByTestId("pos-total")).toContainText("240,00");
  await expect(page.getByText("Paiement en espèces.")).toBeVisible();
  await page.getByRole("textbox", { name: "Montant reçu" }).fill("300");
  await expect(page.getByTestId("pos-stamp")).toContainText("0,60");
  await expect(page.getByTestId("pos-change")).toContainText("59,40");
  await page.getByRole("button", { name: "Valider la vente" }).click();
  const receipt = page.getByRole("dialog", { name: "Ticket de caisse" });
  await expect(receipt).toContainText(`TK-C1-${YEAR}-000001`);
  await expect(receipt).toContainText("Droit de timbre");
  await expect(receipt).toContainText("12345678"); // IF du vendeur
  await expect(receipt).toContainText("À bientôt au Bazar Atlas");
  await receipt.getByRole("button", { name: "Nouvelle vente" }).click();

  // Deuxième vente (espèces seulement pour le moment : pas de carte sans contrat CMI), puis facture sur demande.
  await scan(page, "STY-01");
  await expect(page.getByRole("button", { name: "Carte", exact: true })).toHaveCount(0);
  await expect(page.getByText("Paiement en espèces.")).toBeVisible();
  await page.getByRole("button", { name: "Valider la vente" }).click();
  await expect(page.getByRole("dialog", { name: "Ticket de caisse" })).toContainText(`TK-C1-${YEAR}-000002`);

  await page.goto("/pos/tickets");
  await expect(page.getByRole("heading", { name: "Tickets de caisse" })).toBeVisible();
  await expect(page.getByRole("link", { name: `TK-C1-${YEAR}-000001` })).toBeVisible();
  await page.getByRole("link", { name: `TK-C1-${YEAR}-000002` }).click();
  await page.getByRole("button", { name: "Facturer" }).click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Client" }).selectOption({ label: "Client Comptoir (CLI-000001)" });
  await page.getByRole("dialog").getByRole("button", { name: "Créer la facture" }).click();
  await page.getByRole("link", { name: /^FA-/ }).click();
  await expect(page.getByRole("heading", { name: /^Facture FA-/ })).toBeVisible();
  await expect(page.getByText("Réglée").first()).toBeVisible();
  await expect(page.getByText(/Ticket de caisse TK-C1-\d{4}-000002/)).toBeVisible();

  // Annulation du premier ticket avec motif.
  await page.goto("/pos/tickets");
  await page.getByRole("link", { name: `TK-C1-${YEAR}-000001` }).click();
  await page.getByRole("button", { name: "Annuler le ticket" }).click();
  await page.getByRole("dialog").getByLabel("Motif").fill("Erreur de quantité");
  await page.getByRole("dialog").getByRole("button", { name: "Annuler le ticket" }).click();
  await expect(page.getByText("Annulé").first()).toBeVisible();
  await expect(page.getByText("Erreur de quantité")).toBeVisible();

  // Ticket 80 mm imprimable, en arabe (RTL).
  await page.goto("/pos/tickets");
  const href = await page.getByRole("link", { name: `TK-C1-${YEAR}-000002` }).getAttribute("href");
  await page.goto(`/print/pos/${href!.split("/").pop()}?lang=ar`);
  await expect(page.locator("main.receipt")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("main.receipt")).toContainText("تذكرة");
});

/** One cash sale of one pen (120,00 TTC, exact amount), then back to a new sale. Returns the ticket number shown. */
async function quickSale(page: Page) {
  await scan(page, "6111000000017");
  await expect(page.getByTestId("pos-total")).toContainText("120,00");
  await page.getByRole("button", { name: "Valider la vente" }).click();
  const receipt = page.getByRole("dialog", { name: "Ticket de caisse" });
  await expect(receipt).toBeVisible();
  const text = await receipt.innerText();
  await receipt.getByRole("button", { name: "Nouvelle vente" }).click();
  await expect(receipt).toBeHidden();
  return text;
}

test("caisse hors connexion : vente sans réseau, rechargement, envoi au retour", async ({ page, context }) => {
  test.setTimeout(300_000);
  await setup(page, { offline: true });
  await page.goto("/pos");
  await page.getByRole("button", { name: /C1 — Comptoir/ }).click();
  await expect(page.getByText("Prête pour la vente hors connexion")).toBeVisible({ timeout: 30_000 });

  await context.setOffline(true);
  await expect(page.getByText("Hors connexion", { exact: true })).toBeVisible();
  expect(await quickSale(page)).toContain(`TK-C1-${YEAR}-000001`);
  await expect(page.getByText("1 ticket à envoyer")).toBeVisible();

  // Reload without network: the page comes from the device, the queue and the numbering survive.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Point de vente" })).toBeVisible();
  await expect(page.getByText("1 ticket à envoyer")).toBeVisible();
  expect(await quickSale(page)).toContain(`TK-C1-${YEAR}-000002`);
  await expect(page.getByText("2 tickets à envoyer")).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText("Tous les tickets sont envoyés")).toBeVisible({ timeout: 30_000 });
  await page.goto("/pos/tickets");
  for (const n of ["000001", "000002"]) await expect(page.getByRole("row", { name: new RegExp(`TK-C1-${YEAR}-${n}.*hors connexion`) })).toBeVisible();

  // The session bound to this device is closed from it.
  await page.goto("/cash");
  await page.getByRole("link", { name: "Gérer la session" }).click();
  await page.getByRole("button", { name: "Clôturer la caisse" }).click();
  await page.getByRole("dialog").getByLabel("Montant compté").fill("340.60");
  await page.getByRole("dialog").getByRole("button", { name: "Clôturer la caisse" }).click();
  await expect(page.getByText("Caisse clôturée.").first()).toBeVisible();
});

test("caisse en ligne : vente bloquée sans réseau", async ({ page, context }) => {
  test.setTimeout(300_000);
  await setup(page);
  await page.goto("/pos");
  await page.getByRole("button", { name: /C1 — Comptoir/ }).click();
  await scan(page, "6111000000017");
  await expect(page.getByTestId("pos-total")).toContainText("120,00");
  await context.setOffline(true);
  await expect(page.getByText("Pas de connexion : cette caisse vend uniquement en ligne.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Valider la vente" })).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Valider la vente" })).toBeEnabled();
});
