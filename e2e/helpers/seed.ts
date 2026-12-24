import pg from "pg";
import { loadTestEnv } from "../../tests/setup/test-env";

/** Inserts the signup offer (Mensuelle, small test limits) in the test database (platform role) when missing. */
export async function ensureStarterPlan() {
  const env = loadTestEnv();
  const client = new pg.Client({ connectionString: env.DATABASE_URL_PLATFORM });
  await client.connect();
  await client.query(
    `INSERT INTO plan (id, code, name, limits, modules, price_mad, updated_at)
     VALUES (gen_random_uuid(), 'MENSUELLE', '{"fr":"Mensuelle","ar":"شهري","en":"Monthly"}',
             '{"maxUsers":3,"maxBranches":1,"maxWarehouses":1}', ARRAY['crm','catalog','sales','purchases','expenses','cash','inventory','accounting'], 0, now())
     ON CONFLICT (code) DO UPDATE SET modules = EXCLUDED.modules`,
  );
  // Yearly offer used by the voucher journey (990 DH HT, unlimited).
  await client.query(
    `INSERT INTO plan (id, code, name, limits, modules, price_mad, period, updated_at)
     VALUES (gen_random_uuid(), 'E2E_ANNUELLE', '{"fr":"Annuelle E2E","ar":"سنوي","en":"Yearly E2E"}',
             '{"maxUsers":null,"maxBranches":null,"maxWarehouses":null}', ARRAY['crm','catalog','sales','purchases','expenses','cash','inventory','accounting'], 990, 'YEAR', now())
     ON CONFLICT (code) DO UPDATE SET modules = EXCLUDED.modules`,
  );
  await client.end();
}

/** Moves a company (by its name) to the unlimited E2E yearly offer, so it can hold several warehouses. */
export async function useUnlimitedPlan(companyName: string) {
  await ensureStarterPlan();
  const env = loadTestEnv();
  const client = new pg.Client({ connectionString: env.DATABASE_URL_PLATFORM });
  await client.connect();
  await client.query(`UPDATE tenant SET plan_id = (SELECT id FROM plan WHERE code = 'E2E_ANNUELLE') WHERE name = $1`, [companyName]);
  await client.end();
}
