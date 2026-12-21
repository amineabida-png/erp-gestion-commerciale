import { execSync } from "node:child_process";
import setup from "../tests/setup/global-setup";
import { loadTestEnv } from "../tests/setup/test-env";
import { E2E_SUPER_ADMIN } from "./helpers/super-admin";

export default function e2eSetup() {
  setup();
  // Runs the real seed (plans, UNVERIFIED fiscal referential, Super Admin from the environment) on erp_test.
  const env = loadTestEnv();
  execSync("npx tsx prisma/seed.ts", {
    stdio: "inherit",
    env: { ...process.env, ...env, SEED_ADMIN_EMAIL: E2E_SUPER_ADMIN.email, SEED_ADMIN_PASSWORD: E2E_SUPER_ADMIN.password },
  });
}
