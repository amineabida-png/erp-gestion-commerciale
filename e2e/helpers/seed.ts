import pg from "pg";
import { loadTestEnv } from "../../tests/setup/test-env";

/** Inserts the Starter plan in the test database (platform role) when missing. */
export async function ensureStarterPlan() {
  const env = loadTestEnv();
  const client = new pg.Client({ connectionString: env.DATABASE_URL_PLATFORM });
  await client.connect();
  await client.query(
    `INSERT INTO plan (id, code, name, limits, modules, price_monthly_mad, updated_at)
     VALUES (gen_random_uuid(), 'STARTER', '{"fr":"Starter","ar":"Starter","en":"Starter"}',
             '{"maxUsers":3,"maxBranches":1,"maxWarehouses":1}', ARRAY['crm','catalog','sales','cash','inventory'], 0, now())
     ON CONFLICT (code) DO NOTHING`,
  );
  await client.end();
}
