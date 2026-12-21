import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { appDb } from "@/platform/db/client";
import { sendMail } from "@/platform/mail/mailer";
import { PASSWORD_MIN_LENGTH } from "@/platform/tenancy/signup";
import { listUserTenants } from "./context";

const isProd = process.env.NODE_ENV === "production";

export const auth = betterAuth({
  appName: "ERP",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: process.env.APP_URL ? [process.env.APP_URL] : [],
  database: prismaAdapter(appDb, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    // Accounts are only created by company signup or invitation (one transaction each).
    disableSignUp: true,
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: "Réinitialisation de votre mot de passe",
        text: `Pour choisir un nouveau mot de passe, ouvrez ce lien (valable 1 heure) : ${url}`,
        html: `<p>Pour choisir un nouveau mot de passe, ouvrez ce lien (valable 1 heure) :</p><p><a href="${url}">${url}</a></p>`,
      });
    },
  },
  user: {
    additionalFields: { locale: { type: "string", required: false, input: false } },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    additionalFields: {
      activeTenantId: { type: "string", required: false, input: false },
      supportGrantId: { type: "string", required: false, input: false },
    },
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 15 * 60, max: 5 },
      "/request-password-reset": { window: 15 * 60, max: 3 },
      "/forget-password": { window: 15 * 60, max: 3 },
      "/reset-password": { window: 15 * 60, max: 5 },
    },
  },
  advanced: {
    database: { generateId: "uuid" },
    useSecureCookies: isProd,
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: isProd },
    // X-Real-IP first (set by the proxy); Better Auth rejects a multi-valued X-Forwarded-For without trustedProxies.
    ipAddress: { ipAddressHeaders: ["x-real-ip", "x-forwarded-for"] },
  },
  databaseHooks: {
    session: {
      create: {
        // A user with exactly one company lands directly in it; otherwise they pick one.
        before: async (session) => {
          const tenants = await listUserTenants(session.userId);
          return { data: { ...session, activeTenantId: tenants.length === 1 ? tenants[0].tenantId : null } };
        },
      },
      delete: {
        // Logout (or session expiry cleanup) during a support session: the customer sees the end.
        after: async (session) => {
          const s = session as { userId: string; activeTenantId?: string | null; supportGrantId?: string | null };
          if (!s.supportGrantId) return;
          const { recordSupportSessionEnd } = await import("@/platform/support/audit");
          await recordSupportSessionEnd({ userId: s.userId, activeTenantId: s.activeTenantId ?? null, supportGrantId: s.supportGrantId, reason: "logout" })
            .catch((e) => console.error("[support] audit de fin de session", e));
        },
      },
    },
  },
  plugins: [nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;
