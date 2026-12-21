import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations always run as the schema owner (erp_owner), never as the runtime role.
// PRISMA_MIGRATE_URL lets scripts target the test database explicitly.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.PRISMA_MIGRATE_URL ?? process.env.DATABASE_URL_OWNER,
  },
});
