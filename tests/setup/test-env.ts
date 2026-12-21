import { config } from "dotenv";

// Loads .env and points every database variable at the isolated test database.
export function loadTestEnv(): Record<string, string> {
  const parsed = config({ quiet: true }).parsed ?? {};
  const env: Record<string, string> = { ...parsed, ...(process.env as Record<string, string>) };
  for (const key of ["DATABASE_URL", "DATABASE_URL_OWNER", "DATABASE_URL_PLATFORM"]) {
    const testValue = env[`${key}_TEST`];
    if (!testValue) throw new Error(`${key}_TEST manquant : les tests refusent de tourner hors de la base de test`);
    if (!/\/erp_test(\?|$)/.test(testValue)) throw new Error(`${key}_TEST doit viser la base erp_test`);
    env[key] = testValue;
  }
  env.NODE_ENV = "test";
  return env;
}
