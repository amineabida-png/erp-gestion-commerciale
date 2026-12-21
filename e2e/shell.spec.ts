import { expect, test, type Browser } from "@playwright/test";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ensureStarterPlan } from "./helpers/seed";
import { firstLink, lastMailTo } from "./helpers/mail";
import { login, signupCompany } from "./helpers/signup";

const suffix = randomUUID().slice(0, 8);
const admin = { email: `shell-${suffix}@test.ma`, password: "MotDePasse-Shell-2026", company: `Shell E2E ${suffix}` };
const accountant = { email: `compta-${suffix}@test.ma`, password: "MotDePasse-Compta-2026" };

// The admin signs up once; later tests reuse the saved session instead of logging in again
// (sign-in is rate limited to 5 attempts / 15 min per IP, which the whole suite would exceed).
const STATE = path.join("test-results", `shell-admin-${suffix}.json`);
const adminPage = async (browser: Browser) => (await browser.newContext({ storageState: STATE })).newPage();

test.describe.configure({ mode: "serial" });
test.beforeAll(ensureStarterPlan);

test("le cadre affiche la navigation de l'admin et le thème sombre persiste", async ({ page }) => {
  await signupCompany(page, admin);
  await page.context().storageState({ path: STATE });
  const nav = page.getByRole("navigation", { name: "Navigation principale" }).first();
  for (const item of ["Tableau de bord", "Entreprise", "Agences", "Utilisateurs", "Rôles et droits", "Journal d'audit"]) {
    await expect(nav.getByRole("link", { name: item })).toBeVisible();
  }
  await expect(page.getByTestId("company-name")).toHaveText(admin.company);

  await page.getByRole("button", { name: "Passer en thème sombre" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Passer en thème clair" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test("la barre latérale se replie et reste repliée après rechargement", async ({ browser }) => {
  const page = await adminPage(browser);
  await page.goto("/");
  const sidebar = page.getByTestId("sidebar");
  const wide = (await sidebar.boundingBox())!.width;
  await page.getByRole("button", { name: "Réduire le menu" }).click();
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeLessThan(wide);
  await page.reload();
  await expect(page.getByRole("button", { name: "Déplier le menu" })).toBeVisible();
  await page.getByRole("button", { name: "Déplier le menu" }).click();
});

test("sur mobile (375 px), le menu s'ouvre dans un tiroir et y navigue", async ({ browser }) => {
  const page = await adminPage(browser);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  await expect(page.getByTestId("sidebar")).toBeHidden();
  await page.getByRole("button", { name: "Ouvrir le menu" }).click();
  const drawer = page.getByTestId("mobile-nav");
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: "Agences" }).click();
  await expect(page).toHaveURL(/\/settings\/branches$/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { name: "Agences", level: 1 })).toBeVisible();
});

test("en arabe, la barre latérale est à droite", async ({ browser }) => {
  const page = await adminPage(browser);
  await page.goto("/");
  await page.getByLabel("Langue").selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const sidebar = (await page.getByTestId("sidebar").boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(sidebar.x + sidebar.width).toBeGreaterThan(viewport.width - 4);
  await expect(page.getByRole("link", { name: "الوكالات" })).toBeVisible();
  await page.getByLabel("اللغة").selectOption("fr");
});

test("l'admin crée une agence, invite un comptable qui ne voit que les menus autorisés", async ({ browser }) => {
  const page = await adminPage(browser);

  // Agence
  await page.goto("/settings/branches");
  await page.getByRole("button", { name: "Nouvelle agence" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Code").fill("cas");
  await dlg.getByLabel("Nom").fill("Casablanca centre");
  await dlg.getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: "CAS", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Casablanca centre" })).toBeVisible();

  // Invitation
  await page.goto("/settings/members");
  await page.getByRole("button", { name: "Inviter un utilisateur" }).click();
  const inv = page.getByRole("dialog");
  await inv.getByLabel("Email").fill(accountant.email);
  await inv.getByLabel("Rôle").selectOption({ label: "Comptable" });
  await inv.getByRole("button", { name: "Inviter un utilisateur" }).click();
  await expect(page.getByRole("cell", { name: accountant.email })).toBeVisible();
  await expect(page.getByText("Invité", { exact: true })).toBeVisible();

  await expect.poll(() => lastMailTo(accountant.email)).not.toBeNull();
  const link = firstLink(lastMailTo(accountant.email)!.text!);

  const ctx2 = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}` } });
  const p2 = await ctx2.newPage();
  await p2.goto(link);
  await p2.getByLabel("Votre nom complet").fill("Karim Comptable");
  await p2.getByLabel("Mot de passe").fill(accountant.password);
  await p2.getByRole("button", { name: "Accepter l'invitation" }).click();
  await expect(p2.getByText("Invitation acceptée")).toBeVisible();
  await login(p2, accountant.email, accountant.password);

  const nav = p2.getByRole("navigation", { name: "Navigation principale" }).first();
  for (const item of ["Entreprise", "Exercices", "Numérotation", "Journal d'audit"]) await expect(nav.getByRole("link", { name: item })).toBeVisible();
  for (const item of ["Agences", "Utilisateurs", "Rôles et droits", "Modules"]) await expect(nav.getByRole("link", { name: item })).toHaveCount(0);

  // Accès direct à une page non autorisée : 404, et la page Entreprise est en lecture seule
  const res = await p2.goto("/settings/members");
  expect(res!.status()).toBe(404);
  await p2.goto("/settings/company");
  await expect(p2.getByText("Lecture seule")).toBeVisible();
  await expect(p2.getByLabel("Raison sociale")).toBeDisabled();
  await ctx2.close();

  // Le journal d'audit de l'admin trace la création et l'invitation
  await page.goto("/settings/audit");
  await expect(page.getByText("branch.create").first()).toBeVisible();
  await expect(page.getByText("member.invite").first()).toBeVisible();
});
