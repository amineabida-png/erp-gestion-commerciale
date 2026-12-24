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
  expect(text).not.toMatch(/\b(paymentTerms|attachments|customers|suppliers|errors|products|reports|imports|prices|dunning|apiKeys)\.[a-zA-Z_]+\b/);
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

test("import, tarifs clients, rapports et exports, relances, clés d'API", async ({ page }) => {
  test.setTimeout(300_000);
  const s = randomUUID().slice(0, 8);
  const company = `Atlas Rapports ${s}`;
  await signupCompany(page, { email: `rapports-${s}@test.ma`, password: "MotDePasse-Rapports-2026", company });
  await page.goto("/settings/company");
  await page.getByLabel("Identifiant fiscal (IF)").fill("12345678");
  await page.getByLabel("Taxe professionnelle (TP)").fill("25789654");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Enregistré").first()).toBeVisible();

  // Import de clients : aperçu avec une erreur (rien d'enregistré), puis fichier corrigé
  await page.goto("/imports");
  await expect(page.getByRole("heading", { name: "Import de données" })).toBeVisible();
  const csv = (rows: string[][]) => ({ name: "clients-specimen.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + rows.map((r) => r.join(";")).join("\r\n")) });
  await page.locator("input[name=file]").setInputFiles(csv([["Type", "Raison sociale", "ICE", "Ville"], ["Société", "Grossiste Spécimen SARL", "", "Casablanca"], ["Particulier", "Client Spécimen", "", "Rabat"]]));
  await page.getByRole("button", { name: "Vérifier le fichier" }).click();
  await expect(page.getByText("2 lignes lues : 1 correctes, 1 problèmes.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "L'ICE est obligatoire pour une société." }).or(page.getByRole("cell", { name: /ICE/ })).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Importer/ })).toHaveCount(0);
  await page.locator("input[name=file]").setInputFiles(csv([["Type", "Raison sociale", "ICE", "Adresse", "Ville"], ["Société", "Grossiste Spécimen SARL", "001523456000078", "1 rue Spécimen", "Casablanca"], ["Particulier", "Client Spécimen", "", "2 rue Spécimen", "Rabat"]]));
  await page.getByRole("button", { name: "Vérifier le fichier" }).click();
  await expect(page.getByText("Aucune erreur : vous pouvez lancer l'import.")).toBeVisible();
  await page.getByRole("button", { name: "Importer 2 lignes" }).click();
  await expect(page.getByText("2 lignes enregistrées.").first()).toBeVisible();
  // Produit importé depuis le modèle Excel téléchargé
  const tpl = await page.request.get("/imports/template?type=products");
  expect(tpl.headers()["content-type"]).toContain("spreadsheetml");
  await page.getByLabel("Que voulez-vous importer ?").selectOption("products");
  await page.locator("input[name=file]").setInputFiles({ name: "produits.csv", mimeType: "text/csv", buffer: Buffer.from("Type;Référence;Désignation;Unité;TVA (%);Prix de vente HT\r\nStocké;CIM-35;Ciment spécimen 35 kg;unité;20;80") });
  await page.getByRole("button", { name: "Vérifier le fichier" }).click();
  await page.getByRole("button", { name: "Importer 1 ligne" }).click();
  await expect(page.getByText("1 ligne enregistrée.").first()).toBeVisible();
  await expectNoRawKeys(page);

  // Tarifs : catégorie « Grossistes », prix fixe de 72,50 sur le ciment
  await page.goto("/customers/prices");
  await page.getByRole("button", { name: "Nouvelle catégorie" }).click();
  await page.getByRole("dialog").locator("input[name=name]").fill("Grossistes");
  await page.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("cell", { name: "Grossistes" })).toBeVisible();
  await page.getByRole("button", { name: "Nouveau tarif" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.locator("select[name=partyType]").selectOption("category");
  await dlg.locator("select[name=customerCategoryId]").selectOption({ label: "Grossistes" });
  await dlg.locator("select[name=productId]").selectOption({ label: "CIM-35 — Ciment spécimen 35 kg" });
  await dlg.locator("input[name=value]").fill("72,50");
  await dlg.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("cell", { name: "Catégorie : Grossistes" })).toBeVisible();
  await page.goto("/customers");
  await page.getByRole("link", { name: "Grossiste Spécimen SARL" }).first().click();
  await page.getByRole("link", { name: "Modifier" }).click();
  await page.getByLabel("Catégorie de clients").selectOption({ label: "Grossistes" });
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("main")).toContainText("Grossistes");

  // Facture : le prix du grossiste s'applique au choix du produit
  await page.goto("/sales/invoices/new");
  await page.getByLabel("Client").selectOption({ label: "Grossiste Spécimen SARL (CLI-000001)" });
  await page.getByLabel("Mode de paiement").selectOption("VIREMENT");
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  await page.getByLabel("Produit — ligne 1").selectOption({ label: "CIM-35 — Ciment spécimen 35 kg" });
  await expect(page.getByLabel("Prix unitaire HT — ligne 1")).toHaveValue("72.50");
  await page.getByLabel("Quantité — ligne 1").fill("10");
  await page.getByRole("button", { name: "Enregistrer le brouillon" }).click();
  await confirm(page, "Valider");
  await expect(page.getByRole("heading", { name: /^Facture FA-\d{4}-00001$/ })).toBeVisible();

  // Rapports : CA par client, export Excel et CSV, créances
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Chiffre d'affaires et marges" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Grossiste Spécimen SARL/ })).toContainText("725,00");
  const xlsx = await page.request.get(await page.getByRole("link", { name: "Excel" }).getAttribute("href") as string);
  expect([xlsx.status(), xlsx.headers()["content-type"]]).toEqual([200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);
  expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  const csvRes = await page.request.get(await page.getByRole("link", { name: "CSV" }).getAttribute("href") as string);
  expect(await csvRes.text()).toContain("Grossiste Spécimen SARL");
  await page.getByLabel("Regrouper par").selectOption("product");
  await page.getByRole("button", { name: "Afficher" }).click();
  await expect(page.getByRole("row", { name: /Ciment spécimen 35 kg/ })).toContainText("10,000");
  await page.getByRole("link", { name: "Créances clients" }).click();
  await expect(page.getByRole("row", { name: /Grossiste Spécimen SARL/ })).toContainText("870,00");
  await expectNoRawKeys(page);

  // Relances : la facture n'est pas encore échue
  await page.goto("/sales/dunning");
  await expect(page.getByText("Aucun impayé échu")).toBeVisible();

  // Clé d'API : affichée une fois, puis lecture des clients
  await page.goto("/settings/api-keys");
  await page.getByRole("button", { name: "Nouvelle clé" }).click();
  await page.getByRole("dialog").locator("input[name=name]").fill("Site spécimen");
  await page.getByRole("dialog").getByLabel("Clients").check();
  await page.getByRole("dialog").getByRole("button", { name: "Générer la clé" }).click();
  const key = (await page.getByRole("dialog").locator("code").innerText()).trim();
  expect(key).toMatch(/^erp_[0-9a-f]{12}_/);
  await page.getByRole("button", { name: "J'ai enregistré la clé" }).click();
  const api = await page.request.get("/api/v1/customers", { headers: { authorization: `Bearer ${key}` } });
  expect(api.status()).toBe(200);
  expect((await api.json()).total).toBe(2);
  expect((await page.request.get("/api/v1/stock", { headers: { authorization: `Bearer ${key}` } })).status()).toBe(403);
  await page.reload();
  await expect(page.getByRole("cell", { name: "GET /api/v1/customers" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(key);
  await expectNoRawKeys(page);
});

test("société de services sans stock : choix dans les paramètres, menus adaptés, produit « Service » par défaut", async ({ page }) => {
  test.setTimeout(180_000);
  const s = randomUUID().slice(0, 8);
  await signupCompany(page, { email: `services-${s}@test.ma`, password: "MotDePasse-Services-2026", company: `Atlas Services ${s}` });
  const nav = page.getByRole("navigation").first();
  await page.goto("/settings/company");
  await expect(nav.getByRole("link", { name: "Livraisons", exact: true })).toBeVisible();
  await page.getByLabel("Type d'activité").selectOption("SERVICES");
  await page.getByRole("checkbox", { name: /Avec gestion du stock/ }).uncheck();
  await page.getByRole("button", { name: "Enregistrer l'activité" }).click();
  await expect(page.getByText("Enregistré").first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: /Avec gestion du stock/ })).not.toBeChecked();
  await expect(nav.getByRole("link", { name: "Stock", exact: true })).toHaveCount(0);
  // Les réceptions fournisseurs restent disponibles, comme les bons de livraison (décision du 24/12/2026).
  await expect(nav.getByRole("link", { name: "Réceptions", exact: true })).toBeVisible();
  // Le bon de livraison reste disponible pour une société de services sans stock.
  await nav.getByRole("link", { name: "Livraisons", exact: true }).click();
  await expect(page.getByRole("link", { name: "Nouveau bon de livraison" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Factures", exact: true })).toBeVisible();
  await page.goto("/products/new");
  await expect(page.locator("select[name=kind]")).toHaveValue("SERVICE");
  await page.goto("/reports");
  await expect(page.getByText("Gestion sans stock : le coût des ventes n'est pas suivi, la marge n'est donc pas calculée.")).toBeVisible();
  await expectNoRawKeys(page);
});
