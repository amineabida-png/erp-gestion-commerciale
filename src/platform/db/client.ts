import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { DB_SCHEMA } from "@/platform/db/schema";

// Runtime client: connects as erp_app, which is always subject to Row-Level Security.
// Never query tenant tables with it directly: go through withTenant (./tenant.ts).
function createAppDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL manquant");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: DB_SCHEMA }) });
}

const globalForDb = globalThis as unknown as { appDb?: PrismaClient };
export const appDb = globalForDb.appDb ?? createAppDb();
if (process.env.NODE_ENV !== "production") globalForDb.appDb = appDb;
