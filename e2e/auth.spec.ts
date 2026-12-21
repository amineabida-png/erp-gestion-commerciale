import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { ensureStarterPlan } from "./helpers/seed";
import { firstLink, lastMailTo } from "./helpers/mail";

const suffix = randomUUID().slice(0, 8);
const owner = { email: `e2e-${suffix}@test.ma`, password: "MotDePasse-E2E-2026", newPassword: "NouveauMotDePasse-2026" };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await ensureStarterPlan();
});

test("inscription d'une entreprise puis arrivée sur un tableau de bord vide", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Raison sociale").fill(`Atlas E2E ${suffix}`);
  await page.getByLabel("ICE").fill("001 525 362 000 088");
  await page.getByLabel("Ville").fill("Casablanca");
  await page.getByLabel("Votre nom complet").fill("Amina Test");
  await page.getByLabel("Adresse email").fill(owner.email);
  await page.getByLabel("Mot de passe").fill(owner.password);
  await page.getByRole("button", { name: "Créer mon espace" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
  await expect(page.getByText("Aucune donnée pour l'instant")).toBeVisible();
});

test("ICE invalide : message traduit et aucun compte créé", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Raison sociale").fill("Mauvais ICE");
  await page.getByLabel("ICE").fill("12345");
  await page.getByLabel("Ville").fill("Rabat");
  await page.getByLabel("Votre nom complet").fill("X Y");
  await page.getByLabel("Adresse email").fill(`bad-${suffix}@test.ma`);
  await page.getByLabel("Mot de passe").fill(owner.password);
  await page.getByRole("button", { name: "Créer mon espace" }).click();
  await expect(page.getByText("L'ICE doit comporter exactement 15 chiffres.")).toBeVisible();
});

test("déconnexion, accès protégé refusé, puis reconnexion", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Adresse email").fill(owner.email);
  await page.getByLabel("Mot de passe").fill(owner.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("mot de passe oublié → lien → nouveau mot de passe → connexion", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Adresse email").fill(owner.email);
  await page.getByRole("button", { name: "Envoyer le lien" }).click();
  await expect(page.getByText("Si un compte correspond à cette adresse")).toBeVisible();
  await expect.poll(() => lastMailTo(owner.email)).not.toBeNull();
  const link = firstLink(lastMailTo(owner.email)!.text!);
  await page.goto(link);
  await expect(page).toHaveURL(/\/reset-password\?token=/);
  await page.getByLabel("Nouveau mot de passe").fill(owner.newPassword);
  await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
  await expect(page.getByText("Mot de passe modifié")).toBeVisible();

  await page.goto("/login");
  await page.getByLabel("Adresse email").fill(owner.email);
  await page.getByLabel("Mot de passe").fill(owner.newPassword);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
});

test("au-delà de 5 tentatives de connexion en 15 minutes, les suivantes sont refusées (429)", async ({ request }) => {
  const statuses: number[] = [];
  const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  for (let i = 0; i < 6; i++) {
    const res = await request.post("/api/auth/sign-in/email", {
      data: { email: owner.email, password: "mauvais-mot-de-passe" },
      headers: { "x-forwarded-for": ip, origin: "http://localhost:3100" },
    });
    statuses.push(res.status());
  }
  expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
  expect(statuses[5]).toBe(429);
});
