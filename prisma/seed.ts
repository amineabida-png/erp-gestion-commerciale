// Seed: subscription plans (editable later by the Super Admin). Fiscal referential: task 13.
// Idempotent: safe to run several times. Never inserts demo/fake business data.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const url = process.env.DATABASE_URL_PLATFORM;
if (!url) throw new Error("DATABASE_URL_PLATFORM manquant");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

const PLANS = [
  {
    code: "STARTER",
    name: { fr: "Starter", ar: "Starter", en: "Starter" },
    limits: { maxUsers: 3, maxBranches: 1, maxWarehouses: 1 },
    modules: ["crm", "catalog", "sales", "cash", "inventory"],
    priceMonthlyMad: "0",
  },
  {
    code: "PROFESSIONAL",
    name: { fr: "Professional", ar: "Professional", en: "Professional" },
    limits: { maxUsers: 15, maxBranches: 5, maxWarehouses: 5 },
    modules: ["crm", "catalog", "sales", "cash", "inventory", "purchases", "expenses", "accounting", "reports", "documents", "sales_team"],
    priceMonthlyMad: "0",
  },
  {
    code: "ENTERPRISE",
    name: { fr: "Enterprise", ar: "Enterprise", en: "Enterprise" },
    limits: { maxUsers: null, maxBranches: null, maxWarehouses: null },
    modules: ["crm", "catalog", "sales", "cash", "inventory", "purchases", "expenses", "accounting", "reports", "documents", "sales_team", "pos"],
    priceMonthlyMad: "0",
  },
];

async function main() {
  for (const p of PLANS) {
    // Existing plans are left untouched: prices/limits are managed by the Super Admin.
    await db.plan.upsert({ where: { code: p.code }, update: {}, create: p });
  }
  console.log(`Plans : ${PLANS.map((p) => p.code).join(", ")}`);
}

main().finally(() => db.$disconnect());
