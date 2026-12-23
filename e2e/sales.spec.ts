import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signupCompany } from "./helpers/signup";

// Phase 3 lot B : chaîne devis → commande → livraison partielle → facture → avoir, sur de vraies pages (erp_test).
test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `100.65.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

async function expectNoRawKeys(page: Page) {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\b(sales|errors|units)\.[a-zA-Z_]+\b/);
}
const totals = (page: Page) => page.locator("dl").last();

async function setup(page: Page) {
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `sales-${s}@test.ma`, password: "MotDePasse-Ventes-2026", company: `Atlas Ventes ${s}` });
  // Identifiants légaux requis sur une facture (CGI art. 145-III).
  await page.goto("/settings/company");
  await page.getByLabel("Identifiant fiscal (IF)").fill("12345678");
  await page.getByLabel("Taxe professionnelle (TP)").fill("25789654");
  await page.getByLabel("Banque", { exact: true }).fill("Banque Exemple");
  await page.getByLabel("RIB (24 chiffres)").fill("011 780 0000123456789012 34");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Enregistré").first()).toBeVisible();
  await page.goto("/customers/new");
  await page.getByLabel("Type de client").selectOption("INDIVIDUAL");
  await page.getByLabel("Raison sociale ou nom").fill("Chantier Anfa");
  await page.getByLabel("Adresse de facturation").fill("12 boulevard d'Anfa");
  await page.getByLabel("Ville de facturation").fill("Casablanca");
  await page.getByRole("button", { name: "Créer le client" }).click();
  await expect(page.getByRole("heading", { name: "Chantier Anfa" })).toBeVisible();
}

async function confirm(page: Page, button: string) {
  await page.getByRole("button", { name: button }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
}

test("ventes : devis → commande → livraison partielle → facture → avoir", async ({ page }) => {
  test.setTimeout(180_000);
  await setup(page);

  // Devis de deux lignes (20 % et 10 %), totaux en direct
  await page.getByRole("link", { name: "Devis", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Devis" })).toBeVisible();
  await page.getByRole("link", { name: "Nouveau devis" }).click();
  await page.getByLabel("Client").selectOption({ label: "Chantier Anfa (CLI-000001)" });
  await page.getByLabel("Mode de paiement").selectOption("VIREMENT");
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Désignation — ligne 1").fill("Pose de carrelage");
  await page.getByLabel("Unité — ligne 1").selectOption("M2");
  await page.getByLabel("Quantité — ligne 1").fill("10");
  await page.getByLabel("Prix unitaire HT — ligne 1").fill("150");
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Désignation — ligne 2").fill("Déplacement");
  await page.getByLabel("Quantité — ligne 2").fill("1");
  await page.getByLabel("Prix unitaire HT — ligne 2").fill("200");
  await page.getByLabel("TVA — ligne 2").selectOption("VAT_10");
  await expect(totals(page)).toContainText("1.700,00");
  await expect(totals(page)).toContainText("2.020,00"); // 1 700 HT + 300 (20 % de 1 500) + 20 (10 % de 200)
  // Espèces proposées jusqu'à 5 000 DH TTC seulement (CGI art. 11-II et 106-II).
  const cash = page.getByLabel("Mode de paiement").locator('option[value="ESPECES"]');
  await expect(cash).toBeEnabled();
  await page.getByLabel("Quantité — ligne 1").fill("40"); // 6 200 HT → 7 220 TTC
  await expect(cash).toBeDisabled();
  await expect(page.getByText("Espèces : jusqu'à 5 000 DH TTC seulement")).toBeVisible();
  await page.getByLabel("Quantité — ligne 1").fill("10");
  await expect(cash).toBeEnabled();
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();

  // Brouillon : pas de numéro ; validation
  await expect(page.getByRole("heading", { name: "Devis — brouillon" })).toBeVisible();
  await expectNoRawKeys(page);
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Devis DV-\d{4}-00001$/ })).toBeVisible();
  const quotePage = page.url();
  await page.goto(new URL(quotePage).pathname.replace("/sales/", "/print/sales/") + "?lang=fr");
  await expect(page.locator("main")).toContainText("Bon pour accord — date, signature et cachet du client");
  await expect(page.locator("main")).toContainText("RIB 011780000012345678901234");
  await page.goto(quotePage);
  await expect(page.getByRole("button", { name: "Enregistrer le brouillon" })).toHaveCount(0);
  await expect(totals(page)).toContainText("2.020,00");

  // Commande
  await page.getByRole("button", { name: "Créer la commande" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Commande — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Commande BC-\d{4}-00001$/ })).toBeVisible();

  // Livraison partielle : 4 m² sur 10, sans le déplacement
  await page.getByRole("button", { name: "Créer un bon de livraison" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Quantité — Pose de carrelage").fill("4");
  await dlg.getByLabel("Quantité — Déplacement").fill("0");
  await dlg.getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Bon de livraison — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Bon de livraison BL-\d{4}-00001$/ })).toBeVisible();

  // Facture du livré : 4 × 150 = 600 HT, TVA 120, TTC 720
  await page.getByRole("button", { name: "Créer la facture" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Facture — brouillon" })).toBeVisible();
  await expect(totals(page)).toContainText("720,00");
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture FA-\d{4}-00001$/ })).toBeVisible();
  await expect(page.getByText("25789654")).toBeVisible(); // TP du vendeur figé sur la facture
  await expect(page.getByText("Virement")).toBeVisible(); // mode de paiement (art. 145-III-7°)

  // Impression : montant TTC en lettres dans la langue du document, lisible sur téléphone, PDF au format A4.
  const printPath = new URL(page.url()).pathname.replace("/sales/", "/print/sales/");
  const invoicePage = page.url();
  await page.goto(`${printPath}?lang=fr`);
  await expect(page.locator("main")).toContainText("Arrêtée la présente facture à la somme de : sept cent vingt dirhams TTC.");
  await expect(page.locator("main")).toContainText("Règlement par virement : Banque Exemple — RIB 011780000012345678901234");
  await expect(page.locator("main")).toContainText("Signature et cachet du vendeur");
  await page.goto(`${printPath}?lang=ar`);
  await expect(page.locator("main")).toContainText("سبعمائة وعشرون درهمًا");
  await page.goto(`${printPath}?lang=en`);
  await expect(page.locator("main")).toContainText("seven hundred and twenty dirhams");
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`${printPath}?lang=fr`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  expect(pdf).toMatch(/MediaBox\s*\[\s*0 0 59[45]\.?\d* 84[12]\.?\d*\s*\]/);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(invoicePage);

  // Avoir partiel : 1 m² → 150 HT, 180 TTC
  await page.getByRole("button", { name: "Créer un avoir" }).click();
  await page.getByRole("dialog").getByLabel("Quantité — Pose de carrelage").fill("1");
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Avoir — brouillon" })).toBeVisible();
  await expect(totals(page)).toContainText("180,00");
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Avoir AV-\d{4}-00001$/ })).toBeVisible();
  await expectNoRawKeys(page);

  // Liste des factures
  await page.getByRole("link", { name: "Factures", exact: true }).click();
  await expect(page.getByRole("link", { name: /FA-\d{4}-00001/ })).toBeVisible();
});

test("ventes : une facture validée n'a plus de bouton de modification ni d'annulation", async ({ page }) => {
  test.setTimeout(120_000);
  await setup(page);
  await page.goto("/sales/invoices/new");
  await page.getByLabel("Client").selectOption({ label: "Chantier Anfa (CLI-000001)" });
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Désignation — ligne 1").fill("Conseil");
  await page.getByLabel("Unité — ligne 1").selectOption("HOUR");
  await page.getByLabel("Quantité — ligne 1").fill("1,5");
  await page.getByLabel("Prix unitaire HT — ligne 1").fill("400");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Facture — brouillon" })).toBeVisible();
  // Sans mode de paiement, la facture n'est pas validée (CGI art. 145-III-7°) et le message s'affiche.
  await page.getByRole("button", { name: "Valider" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Valider" }).click();
  await expect(page.getByText("Indiquez le mode de paiement").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Mode de paiement").selectOption("CHEQUE");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByText("Brouillon enregistré").first()).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture FA-/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Annuler le document" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Supprimer le brouillon" })).toHaveCount(0);
  await expect(totals(page)).toContainText("720,00"); // 1,5 × 400 = 600 HT + 120
});

test("ventes : un bon de livraison déjà facturé ne peut plus être annulé", async ({ page }) => {
  test.setTimeout(150_000);
  await setup(page);
  await page.goto("/sales/orders/new");
  await page.getByLabel("Client").selectOption({ label: "Chantier Anfa (CLI-000001)" });
  await page.getByLabel("Mode de paiement").selectOption("VIREMENT");
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Désignation — ligne 1").fill("Sable");
  await page.getByLabel("Quantité — ligne 1").fill("3");
  await page.getByLabel("Prix unitaire HT — ligne 1").fill("100");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Commande BC-/ })).toBeVisible();
  await page.getByRole("button", { name: "Créer un bon de livraison" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Bon de livraison BL-/ })).toBeVisible();
  const deliveryUrl = page.url();
  await page.getByRole("button", { name: "Créer la facture" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture FA-/ })).toBeVisible();
  await page.goto(deliveryUrl);
  await confirm(page, "Annuler le document");
  await expect(page.getByText("Ce document a déjà une suite validée").first()).toBeVisible();
});

test("encaissements : caisse, règlement partiel en espèces avec timbre, solde par chèque, clôture avec écart", async ({ page }) => {
  test.setTimeout(240_000);
  await setup(page);
  // Facture 10 × 80 HT, TVA 20 % → 960,00 TTC
  await page.goto("/sales/invoices/new");
  await page.getByLabel("Client").selectOption({ label: "Chantier Anfa (CLI-000001)" });
  await page.getByLabel("Mode de paiement").selectOption("ESPECES");
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Désignation — ligne 1").fill("Sacs de ciment");
  await page.getByLabel("Quantité — ligne 1").fill("10");
  await page.getByLabel("Prix unitaire HT — ligne 1").fill("80");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Facture — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture FA-/ })).toBeVisible();
  const invoiceUrl = page.url();
  await expect(page.getByText("Non réglée")).toBeVisible();

  // Caisse et session (fond de 200 DH)
  await page.getByRole("navigation").getByRole("link", { name: "Caisse", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Caisse", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Nouvelle caisse" }).click();
  await page.getByRole("dialog").getByLabel("Code").fill("C1");
  await page.getByRole("dialog").getByLabel("Nom").fill("Comptoir");
  await page.getByRole("dialog").getByRole("button", { name: "Créer" }).click();
  await expect(page.getByText("Caisse créée.").first()).toBeVisible();
  await page.getByRole("button", { name: "Ouvrir la caisse" }).click();
  await page.getByRole("dialog").getByLabel("Fond de caisse").fill("200");
  await page.getByRole("dialog").getByRole("button", { name: "Ouvrir la caisse" }).click();
  await expect(page.getByRole("link", { name: "Gérer la session" })).toBeVisible();

  // Règlement partiel de 500 en espèces depuis la facture : timbre 0,25 % = 1,25
  await page.goto(invoiceUrl);
  await page.getByRole("link", { name: "Nouvel encaissement" }).click();
  const amount = page.getByLabel(/^Montant pour la facture FA-/);
  await expect(amount).toHaveValue("960.00");
  await amount.fill("500");
  const recap = page.locator("dl").last();
  await expect(recap).toContainText("1,25");
  await expect(recap).toContainText("501,25");
  await page.getByRole("button", { name: "Enregistrer l'encaissement" }).click();
  await expect(page.getByRole("heading", { name: /^Reçu RG-\d{4}-00001$/ })).toBeVisible();
  await expect(page.getByText("Réglé en espèces.")).toBeVisible();
  await page.goto(new URL(page.url()).pathname.replace("/sales/payments/", "/print/payments/") + "?lang=fr");
  await expect(page.locator("main")).toContainText("Arrêté le présent reçu à la somme de : cinq cent un dirhams et vingt-cinq centimes.");
  await page.goBack();
  await expect(page.locator("main")).not.toContainText(/\b(payments|errors)\.[a-zA-Z_]+\b/);

  // Reste dû 460 : solde par chèque
  await page.goto(invoiceUrl);
  await expect(page.getByText("Partiellement réglée")).toBeVisible();
  await page.getByRole("link", { name: "Nouvel encaissement" }).click();
  await page.getByLabel("Mode de règlement").selectOption("CHEQUE");
  await page.getByRole("button", { name: "Tout régler" }).click();
  await page.getByRole("button", { name: "Enregistrer l'encaissement" }).click();
  await expect(page.getByText("Indiquez").first()).toBeVisible(); // n° du chèque obligatoire
  await page.getByLabel("N° du chèque").fill("CHQ-0042");
  await page.getByRole("button", { name: "Enregistrer l'encaissement" }).click();
  await expect(page.getByRole("heading", { name: /^Reçu RG-\d{4}-00002$/ })).toBeVisible();
  await page.goto(invoiceUrl);
  await expect(page.getByText("Réglée", { exact: true })).toBeVisible();

  // Clôture : attendu 200 + 501,25 = 701,25 ; compté 700 → écart −1,25
  await page.goto("/cash");
  await page.getByRole("link", { name: "Gérer la session" }).click();
  await expect(page.getByText("Encaissement client")).toBeVisible();
  await page.getByRole("button", { name: "Clôturer la caisse" }).click();
  await expect(page.getByRole("dialog")).toContainText("701,25");
  await page.getByRole("dialog").getByLabel("Montant compté").fill("700");
  await page.getByRole("dialog").getByRole("button", { name: "Clôturer la caisse" }).click();
  await expect(page.getByText("Caisse clôturée.").first()).toBeVisible();
  await expect(page.locator("main")).toContainText(/[-−]1,25/);
  await expect(page.getByRole("button", { name: "Ajouter un mouvement" })).toHaveCount(0);
});

test("stock et comptabilité : stock initial, sortie au BL au coût moyen, écriture de la facture au journal", async ({ page }) => {
  test.setTimeout(240_000);
  await setup(page);
  // Entrepôt et produit stocké
  await page.goto("/settings/warehouses");
  await page.getByRole("button", { name: "Nouvel entrepôt" }).first().click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Code" }).fill("DEP1");
  await page.getByRole("dialog").getByRole("textbox", { name: "Nom" }).fill("Dépôt central");
  await page.getByRole("dialog").getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: "Dépôt central" })).toBeVisible();
  await page.goto("/products/new");
  await page.getByRole("combobox", { name: "Type" }).selectOption("STOCK");
  await page.getByRole("textbox", { name: "Référence" }).fill("CIM-35");
  await page.getByRole("textbox", { name: "Désignation" }).fill("Ciment 35 kg");
  await page.getByRole("combobox", { name: "Unité" }).selectOption("UNIT");
  await page.getByRole("combobox", { name: "TVA" }).selectOption("VAT_20");
  await page.getByRole("textbox", { name: "Prix de vente HT (MAD)" }).fill("80");
  await page.getByRole("button", { name: "Créer le produit" }).click();
  await expect(page.getByRole("heading", { name: "Produits" })).toBeVisible();

  // Mise en place du stock : entrepôt suivi, stock initial 10 à 50, réception 10 à 62 → coût moyen 56
  await page.getByRole("navigation").getByRole("link", { name: "Stock", exact: true }).first().click();
  await page.getByRole("button", { name: "Démarrer le suivi du stock" }).click();
  await expect(page.getByText("Suivi du stock démarré.").first()).toBeVisible();
  for (const [kind, qty, cost] of [["OPENING", "10", "50"], ["RECEIPT", "10", "62"]]) {
    await page.getByRole("button", { name: "Entrée en stock" }).click();
    const d = page.getByRole("dialog");
    await d.getByRole("combobox", { name: "Type" }).selectOption(kind);
    await d.getByRole("combobox", { name: "Produit" }).selectOption({ label: "CIM-35 — Ciment 35 kg" });
    await d.getByRole("textbox", { name: "Quantité" }).fill(qty);
    await d.getByRole("textbox", { name: "Coût unitaire HT" }).fill(cost);
    await d.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Entrée enregistrée.").first()).toBeVisible();
    await expect(d).toHaveCount(0);
  }
  const row = page.getByRole("row", { name: /CIM-35/ });
  await expect(row).toContainText("20");
  await expect(row).toContainText("56,00");
  await expect(row).toContainText("1.120,00");

  // Bon de livraison de 4 : sortie à 56 → 16 en stock pour 896
  await page.goto("/sales/deliveries/new");
  await page.getByLabel("Client").selectOption({ label: "Chantier Anfa (CLI-000001)" });
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Produit — ligne 1").selectOption({ label: "CIM-35 — Ciment 35 kg" });
  await page.getByLabel("Quantité — ligne 1").fill("4");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Bon de livraison — brouillon" })).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Bon de livraison BL-/ })).toBeVisible();
  await page.goto("/inventory");
  await expect(page.getByRole("row", { name: /CIM-35/ })).toContainText("896,00");

  // Facture du BL → écriture au journal des ventes : 3421 / 7111 / 4455
  await page.goBack();
  await page.goto("/sales/deliveries");
  await page.getByRole("link", { name: /^BL-/ }).first().click();
  await page.getByRole("button", { name: "Créer la facture" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page.getByRole("heading", { name: "Facture — brouillon" })).toBeVisible();
  await page.getByLabel("Mode de paiement").selectOption("VIREMENT");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await expect(page.getByText("Brouillon enregistré").first()).toBeVisible();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture FA-/ })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Comptabilité", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Journal comptable" })).toBeVisible();
  const entry = page.locator("main").getByText(/^VT-\d{4}-00001$/).locator("xpath=ancestor::*[contains(@class,'overflow-x-auto')][1]");
  await expect(entry).toContainText("Clients");
  await expect(entry).toContainText("Ventes de marchandises au Maroc");
  await expect(entry).toContainText("384,00"); // 4 × 80 = 320 HT + 64 TVA
  await expect(page.locator("main")).not.toContainText(/\b(accounting|inventory|errors)\.[a-zA-Z_]+\b/);
  await page.getByRole("navigation", { name: "Sous-menu de la comptabilité" }).getByRole("link", { name: "Balance", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Balance générale" })).toBeVisible();
  await expect(page.locator("tfoot")).toContainText("384,00");

  // PDF de la facture : feuille A4 en français puis en arabe (RTL), mentions de l'art. 145-III
  await page.goto("/sales/invoices");
  await page.getByRole("link", { name: /^FA-/ }).first().click();
  const pdfHref = await page.getByRole("link", { name: "PDF FR" }).getAttribute("href");
  expect(pdfHref).toMatch(/^\/print\/sales\/invoices\/[0-9a-f-]{36}\?lang=fr$/);
  await page.goto(pdfHref!);
  const sheet = page.locator("main.sheet");
  await expect(sheet).toHaveAttribute("dir", "ltr");
  for (const text of ["Facture", "ICE", "Chantier Anfa", "Ciment 35 kg", "TVA 20 % sur", "384,00", "Virement"]) await expect(sheet).toContainText(text);
  await expect(sheet).toContainText(/FA-\d{4}-\d+/);
  await page.getByRole("link", { name: "العربية" }).click();
  await expect(sheet).toHaveAttribute("dir", "rtl");
  await expect(sheet).toHaveAttribute("lang", "ar");
  for (const text of ["فاتورة", "العميل", "Ciment 35 kg"]) await expect(sheet).toContainText(text);
  await expect(page.locator("body")).not.toContainText(/\b(print|sales|units)\.[a-zA-Z_]+\b/);
  const pdf = await page.pdf({ format: "A4" });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  await page.screenshot({ path: "test-results/facture-ar.png", fullPage: true });

  // Tableau de bord calculé sur ces opérations : CA HT 320, reste dû 384, stock valorisé 896
  await page.goto("/");
  const figures = page.getByRole("region", { name: "Chiffres clés" });
  await expect(figures).toContainText("Chiffre d'affaires du mois");
  await expect(figures).toContainText("320,00");
  await expect(figures).toContainText("384,00");
  await expect(figures).toContainText("896,00");
  await expect(page.getByRole("heading", { name: "Chiffre d'affaires par mois" })).toBeVisible();
});
