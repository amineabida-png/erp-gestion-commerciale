import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { DB_SCHEMA } from "@/platform/db/schema";

// Super Admin client: connects as erp_platform (BYPASSRLS).
// Import is restricted by ESLint to src/platform/admin/** and src/app/(admin)/**.
function createPlatformDb() {
  const connectionString = process.env.DATABASE_URL_PLATFORM;
  if (!connectionString) throw new Error("DATABASE_URL_PLATFORM manquant");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: DB_SCHEMA }) });
}

const globalForDb = globalThis as unknown as { platformDb?: PrismaClient };
export const platformDb = globalForDb.platformDb ?? createPlatformDb();
if (process.env.NODE_ENV !== "production") globalForDb.platformDb = platformDb;
