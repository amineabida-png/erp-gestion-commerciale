import { expect, type Page } from "@playwright/test";

/** Signs up a new company through the UI and lands on the dashboard. */
export async function signupCompany(page: Page, o: { company: string; email: string; password: string; name?: string }) {
  await page.goto("/signup");
  await page.getByLabel("Raison sociale").fill(o.company);
  await page.getByLabel("ICE").fill("001525362000088");
  await page.getByLabel("Ville").fill("Casablanca");
  await page.getByLabel("Votre nom complet").fill(o.name ?? "Admin E2E");
  await page.getByLabel("Adresse email").fill(o.email);
  await page.getByLabel("Mot de passe").fill(o.password);
  await page.getByRole("button", { name: "Créer mon espace" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
}

export async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Adresse email").fill(email);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
}
