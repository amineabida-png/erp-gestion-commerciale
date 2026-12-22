import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { firstLink, lastMailTo } from "./helpers/mail";
import { signupCompany, login } from "./helpers/signup";
import { E2E_SUPER_ADMIN } from "./helpers/super-admin";

// Parcours complet de la phase 1, sur de vraies pages et une vraie base (erp_test).
const s = randomUUID().slice(0, 8);
const owner = { email: `p1-${s}@test.ma`, password: "MotDePasse-Phase1-2026", company: `Atlas Phase1 ${s}` };
const accountant = { email: `p1-compta-${s}@test.ma`, password: "MotDePasse-Compta-P1-2026" };
const ip = () => ({ "x-forwarded-for": `198.18.0.${Math.floor(Math.random() * 200) + 1}` });

test("phase 1 de bout en bout : inscription → profil → agence → entrepôt → comptable (fr puis ar) → support → audit", async ({ page, browser }) => {
  test.setTimeout(180_000);

  // 1. Inscription
  await signupCompany(page, owner);

  // 2. Profil de l'entreprise (ICE déjà saisi à l'inscription)
  await page.goto("/settings/company");
  await expect(page.getByLabel("ICE")).toHaveValue("001525362000088");
  await page.getByLabel("Identifiant fiscal (IF)").fill("12345678");
  await page.getByLabel("Registre du commerce (RC)").fill("456789");
  await page.getByLabel("Ville du tribunal (RC)").fill("Casablanca");
  await page.getByLabel("Taxe professionnelle (TP)").fill("34567890");
  await page.getByLabel("Forme juridique").selectOption("SARL");
  const actionRequest = page.waitForRequest((r) => r.method() === "POST" && !!r.headers()["next-action"]);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  const saved = await actionRequest;
  await expect(page.getByText("Modifications enregistrées.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Identifiant fiscal (IF)")).toHaveValue("12345678");

  // 3. Agence et 4. entrepôt rattaché
  await page.goto("/settings/branches");
  await page.getByRole("button", { name: "Nouvelle agence" }).first().click();
  await page.getByRole("dialog").getByLabel("Code").fill("RBT");
  await page.getByRole("dialog").getByLabel("Nom").fill("Rabat Agdal");
  await page.getByRole("dialog").getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: "Rabat Agdal" })).toBeVisible();

  await page.goto("/settings/warehouses");
  await page.getByRole("button", { name: "Nouvel entrepôt" }).first().click();
  const wh = page.getByRole("dialog");
  await wh.getByLabel("Code").fill("DEP1");
  await wh.getByLabel("Nom").fill("Dépôt Agdal");
  await wh.getByLabel("Agence").selectOption({ label: "RBT — Rabat Agdal" });
  await wh.getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("cell", { name: "Dépôt Agdal" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "RBT — Rabat Agdal" })).toBeVisible();

  // 5. Invitation d'un comptable et 6. acceptation
  await page.goto("/settings/members");
  await page.getByRole("button", { name: "Inviter un utilisateur" }).click();
  const inv = page.getByRole("dialog");
  await inv.getByLabel("Email").fill(accountant.email);
  await inv.getByLabel("Rôle").selectOption({ label: "Comptable" });
  await inv.getByRole("button", { name: "Inviter un utilisateur" }).click();
  await expect(page.getByRole("cell", { name: accountant.email })).toBeVisible();
  await expect.poll(() => lastMailTo(accountant.email)).not.toBeNull();

  const accCtx = await browser.newContext({ extraHTTPHeaders: ip() });
  const acc = await accCtx.newPage();
  await acc.goto(firstLink(lastMailTo(accountant.email)!.text!));
  await acc.getByLabel("Votre nom complet").fill("Karim Comptable");
  await acc.getByLabel("Mot de passe").fill(accountant.password);
  await acc.getByRole("button", { name: "Accepter l'invitation" }).click();
  await expect(acc.getByText("Invitation acceptée")).toBeVisible();
  await login(acc, accountant.email, accountant.password);

  // 7. Changement de langue : le comptable passe en arabe (RTL)
  await acc.getByLabel("Langue").selectOption("ar");
  await expect(acc.locator("html")).toHaveAttribute("dir", "rtl");
  await acc.goto("/settings/company");
  await expect(acc.getByRole("heading", { name: "المقاولة", level: 1 })).toBeVisible();
  await expect(acc.getByText("قراءة فقط")).toBeVisible();

  // 8. Le comptable ne peut pas modifier le profil : pas de bouton…
  await expect(acc.getByRole("button", { name: "حفظ" })).toHaveCount(0);
  await expect(acc.getByLabel("الاسم القانوني")).toBeDisabled();
  // … et l'action serveur, rejouée directement avec sa session, est refusée.
  const direct = await accCtx.request.post(saved.url(), {
    headers: { ...saved.headers(), cookie: (await accCtx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") },
    data: saved.postData() ?? "",
  });
  expect(direct.ok()).toBe(true);
  expect(await direct.text()).toContain("FORBIDDEN");
  await page.goto("/settings/company");
  await expect(page.getByLabel("Identifiant fiscal (IF)")).toHaveValue("12345678");

  // 9. L'admin accorde un accès support
  await page.goto("/settings/support");
  await page.getByRole("button", { name: "Autoriser" }).click();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();

  // 10. Le Super Admin l'utilise
  const sa = await (await browser.newContext({ extraHTTPHeaders: ip() })).newPage();
  await sa.goto("/login");
  await sa.getByLabel("Adresse email").fill(E2E_SUPER_ADMIN.email);
  await sa.getByLabel("Mot de passe").fill(E2E_SUPER_ADMIN.password);
  await sa.getByRole("button", { name: "Se connecter" }).click();
  await sa.getByRole("link", { name: "Espace Super Admin" }).click();
  await sa.goto("/admin/support");
  await sa.getByRole("row", { name: new RegExp(owner.company) }).getByRole("button", { name: "Ouvrir une session support" }).click();
  await expect(sa.getByTestId("support-banner")).toBeVisible();
  await sa.goto("/settings/warehouses");
  await expect(sa.getByRole("cell", { name: "Dépôt Agdal" })).toBeVisible();
  await sa.getByRole("button", { name: "Terminer la session" }).click();
  await expect(sa).toHaveURL(/\/admin\/support$/);

  // 11. L'audit montre tout, y compris les accès du support
  await page.goto("/settings/audit");
  for (const action of ["company.update", "branch.create", "warehouse.create", "member.invite", "member.accept", "support.grant", "support.session_start", "support.read", "support.session_end"]) {
    await expect(page.getByText(action, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByText("Support", { exact: true }).first()).toBeVisible();
});
