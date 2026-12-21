import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import { signupCompany } from "./helpers/signup";
import { E2E_SUPER_ADMIN } from "./helpers/super-admin";
import { loadTestEnv } from "../tests/setup/test-env";

const suffix = randomUUID().slice(0, 8);
const owner = { email: `abo-${suffix}@test.ma`, password: "MotDePasse-Abo-2026", company: `Abo E2E ${suffix}` };
const STATE = path.join("test-results", `abo-owner-${suffix}.json`);
const ip = () => ({ "x-forwarded-for": `192.0.2.${Math.floor(Math.random() * 200) + 1}` });

/** Puts the company on a paid plan (299 MAD HT) with an expired trial, and fills the platform profile. */
async function expireTrialOnPaidPlan() {
  const client = new pg.Client({ connectionString: loadTestEnv().DATABASE_URL_PLATFORM });
  await client.connect();
  try {
    const plan = await client.query<{ id: string }>(
      `INSERT INTO plan (id, code, name, limits, modules, price_monthly_mad, updated_at)
       VALUES (gen_random_uuid(), $1, '{"fr":"Pro E2E","ar":"Pro E2E","en":"Pro E2E"}', '{"maxUsers":10,"maxBranches":5,"maxWarehouses":5}', ARRAY[]::text[], 299, now())
       RETURNING id`, [`PRO_${suffix.toUpperCase()}`]);
    await client.query(`UPDATE tenant SET plan_id = $1, trial_ends_at = now() - interval '1 day' WHERE name = $2`, [plan.rows[0].id, owner.company]);
    await client.query(
      `INSERT INTO platform_setting (id, legal_name, ice, tax_id, rc, rc_city, address, city, bank_name, rib, updated_at)
       VALUES (1, 'Plateforme SARL', '001234567000089', '12345678', '1234', 'Casablanca', '1 rue', 'Casablanca', 'Banque E2E', '011780000012345678901234', now())
       ON CONFLICT (id) DO UPDATE SET legal_name = EXCLUDED.legal_name, ice = EXCLUDED.ice, tax_id = EXCLUDED.tax_id, rc = EXCLUDED.rc,
         rc_city = EXCLUDED.rc_city, address = EXCLUDED.address, city = EXCLUDED.city, bank_name = EXCLUDED.bank_name, rib = EXCLUDED.rib`);
  } finally {
    await client.end();
  }
}

test.describe.configure({ mode: "serial" });

test("abonnement : essai expiré → facture émise → paiement déclaré par le client → validé par la plateforme", async ({ browser }) => {
  const client = await (await browser.newContext({ extraHTTPHeaders: ip() })).newPage();
  await signupCompany(client, owner);
  await client.context().storageState({ path: STATE });
  await expireTrialOnPaidPlan();

  // Essai expiré : lecture seule, le bandeau mène à la page Abonnement
  await client.goto("/");
  await client.getByRole("link", { name: "Voir mon abonnement" }).click();
  await expect(client.getByRole("heading", { name: "Abonnement", level: 1 })).toBeVisible();
  await expect(client.getByText("Aucune facture pour le moment.")).toBeVisible();

  // Super Admin : émission des factures dues
  const sa = await (await browser.newContext({ extraHTTPHeaders: ip() })).newPage();
  await sa.goto("/login");
  await sa.getByLabel("Adresse email").fill(E2E_SUPER_ADMIN.email);
  await sa.getByLabel("Mot de passe").fill(E2E_SUPER_ADMIN.password);
  await sa.getByRole("button", { name: "Se connecter" }).click();
  await expect(sa.getByRole("link", { name: "Espace Super Admin" })).toBeVisible();
  await sa.goto("/admin/billing");
  await sa.getByRole("button", { name: "Émettre les factures dues" }).click();
  await expect(sa.getByText(/facture\(s\) émise\(s\)/)).toBeVisible();
  await sa.reload();
  const invoiceRow = sa.getByRole("row", { name: new RegExp(owner.company) });
  await expect(invoiceRow).toContainText(/358,80/);
  await expect(invoiceRow).toContainText("À régler");

  // Client : la facture apparaît, s'ouvre en version imprimable
  await client.reload();
  await client.getByRole("link", { name: /^ABO-\d{4}-\d{5}$/ }).click();
  await expect(client.getByTestId("invoice-document")).toContainText("Facture d'abonnement");
  await expect(client.getByTestId("invoice-document")).toContainText(owner.company);
  await expect(client.getByTestId("invoice-document")).toContainText(/358,80/);
  await expect(client.getByRole("button", { name: "Imprimer" })).toBeVisible();

  // Client (encore en lecture seule) : déclaration du paiement
  await client.getByRole("link", { name: /Retour à l'abonnement/ }).click();
  await client.getByRole("button", { name: "Déclarer un paiement" }).click();
  const dialog = client.getByRole("dialog");
  await dialog.getByLabel("Référence").fill(`VIR-${suffix}`);
  await dialog.getByRole("button", { name: "Déclarer un paiement" }).click();
  await expect(client.getByRole("cell", { name: `VIR-${suffix}` })).toBeVisible();
  await expect(client.getByText("En vérification")).toBeVisible();

  // Super Admin : validation
  await sa.reload();
  const pendingRow = sa.getByRole("row", { name: new RegExp(`VIR-${suffix}`) });
  await pendingRow.getByRole("button", { name: "Valider" }).click();
  await sa.getByRole("dialog").getByRole("button", { name: "Valider" }).click();
  await expect(sa.getByText("Aucun paiement en attente.")).toBeVisible();

  // Client : facture réglée, période payée, plus de bandeau de lecture seule
  await client.reload();
  await expect(client.getByText("Réglée", { exact: true })).toBeVisible();
  await expect(client.getByText("Payé jusqu'au")).toBeVisible();
  await expect(client.getByRole("link", { name: "Voir mon abonnement" })).toHaveCount(0);
});
