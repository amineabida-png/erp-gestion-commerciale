// Seed: subscription plans, fiscal referential (UNVERIFIED) and the first Super Admin (from the environment).
// Idempotent: safe to run several times. Never inserts demo/fake business data.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { dbSchemaFromEnv } from "../src/platform/db/schema";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "better-auth/crypto";
import { FISCAL_SEED } from "./fiscal-seed-data";

const url = process.env.DATABASE_URL_PLATFORM;
if (!url) throw new Error("DATABASE_URL_PLATFORM manquant");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema: dbSchemaFromEnv(process.env.DATABASE_SCHEMA) }) });

// The owner's three offers (22/12/2026): unlimited, same modules, prices HT in MAD.
const ALL_MODULES = ["crm", "catalog", "sales", "cash", "inventory", "purchases", "expenses", "accounting", "reports", "documents", "sales_team", "pos"];
const UNLIMITED = { maxUsers: null, maxBranches: null, maxWarehouses: null };
const PLANS = [
  { code: "MENSUELLE", name: { fr: "Mensuelle", ar: "شهري", en: "Monthly" }, limits: UNLIMITED, modules: ALL_MODULES, priceMad: "99", period: "MONTH" as const, maxSubscriptions: null },
  { code: "ANNUELLE", name: { fr: "Annuelle", ar: "سنوي", en: "Yearly" }, limits: UNLIMITED, modules: ALL_MODULES, priceMad: "990", period: "YEAR" as const, maxSubscriptions: null },
  { code: "A_VIE", name: { fr: "À vie", ar: "مدى الحياة", en: "Lifetime" }, limits: UNLIMITED, modules: ALL_MODULES, priceMad: "3990", period: "LIFETIME" as const, maxSubscriptions: 15 },
];
/** Offers of the first version, kept (companies may still point to them) but no longer offered. */
const RETIRED_PLANS = ["STARTER", "PROFESSIONAL", "ENTERPRISE"];

async function main() {
  for (const p of PLANS) {
    // Existing plans are left untouched: prices/limits are managed by the Super Admin.
    await db.plan.upsert({ where: { code: p.code }, update: {}, create: p });
  }
  await db.plan.updateMany({ where: { code: { in: RETIRED_PLANS } }, data: { active: false } });
  console.log(`Plans : ${PLANS.map((p) => p.code).join(", ")} (retirées : ${RETIRED_PLANS.join(", ")})`);

  // Fiscal rules: inserted once, never overwritten (a validated rule must not be reset to UNVERIFIED).
  const date = (s: string) => new Date(`${s}T00:00:00Z`);
  for (const r of FISCAL_SEED.vat) {
    await db.taxRule.upsert({
      where: { code_effectiveFrom: { code: r.code, effectiveFrom: date(r.effectiveFrom) } },
      update: {},
      create: { ...r, label: r.label, effectiveFrom: date(r.effectiveFrom) },
    });
  }
  for (const r of FISCAL_SEED.stamp) {
    await db.stampDutyRule.upsert({
      where: { code_effectiveFrom: { code: r.code, effectiveFrom: date(r.effectiveFrom) } },
      update: {},
      create: { ...r, effectiveFrom: date(r.effectiveFrom) },
    });
  }
  for (const m of FISCAL_SEED.mentions) {
    await db.invoiceMentionRule.upsert({ where: { key: m.key }, update: {}, create: m });
  }
  console.log(`Référentiel fiscal : ${FISCAL_SEED.vat.length} taux de TVA, ${FISCAL_SEED.stamp.length} timbre, ${FISCAL_SEED.mentions.length} mentions (statut UNVERIFIED)`);

  // First Super Admin, only when both variables are set. Nothing is hard-coded.
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    if (password.length < 12) throw new Error("SEED_ADMIN_PASSWORD : 12 caractères minimum");
    let user = await db.user.findUnique({ where: { email } });
    if (!user) {
      user = await db.user.create({ data: { email, name: "Super Admin", emailVerified: true } });
      await db.account.create({
        data: { userId: user.id, accountId: user.id, providerId: "credential", password: await hashPassword(password) },
      });
    }
    await db.platformAdmin.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id } });
    console.log("Super Admin : compte présent");
  } else {
    console.log("Super Admin : SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD absents, aucun compte créé");
  }
}

main().finally(() => db.$disconnect());
