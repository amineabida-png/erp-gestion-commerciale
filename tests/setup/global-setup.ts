import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { loadTestEnv } from "./test-env";

// Resets the TEST database to the current migrations before the run.
export default function setup() {
  const env = loadTestEnv();
  if (!existsSync("prisma/migrations")) return;
  execSync("npx prisma migrate reset --force", {
    stdio: "inherit",
    env: {
      ...process.env,
      ...env,
      PRISMA_MIGRATE_URL: env.DATABASE_URL_OWNER,
      // Consent given by the project owner on 2026-12-21 for resetting the LOCAL erp_test
      // database only (loadTestEnv refuses any URL that is not erp_test).
      PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION: "Oui, erp_test uniquement (Recommandé)",
    },
  });
}
