import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { appDb } from "@/platform/db/client";
import { withTenant, type Tx } from "@/platform/db/tenant";
import { sendMail } from "@/platform/mail/mailer";
import { PASSWORD_MIN_LENGTH } from "@/platform/tenancy/signup";

export const INVITATION_DAYS = 7;

export class InvitationError extends Error {
  constructor(public code: "INVALID" | "PASSWORD_REQUIRED" | "NAME_REQUIRED" | "LOGIN_REQUIRED") {
    super(`invitation: ${code}`);
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Creates a single-use token for a membership; only its hash is stored.
 * Returns the link and whether it was emailed; when it was not (no email configured), the inviter passes it on.
 */
export async function issueInvitation(tx: Tx, args: { tenantId: string; membershipId: string; email: string; companyName: string }) {
  const secret = randomBytes(32).toString("base64url");
  const token = `${args.membershipId}.${secret}`;
  await tx.verification.deleteMany({ where: { identifier: `invite:${args.membershipId}` } });
  await tx.verification.create({
    data: {
      identifier: `invite:${args.membershipId}`,
      value: JSON.stringify({ hash: sha256(secret), tenantId: args.tenantId }),
      expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
    },
  });
  const url = `${process.env.APP_URL ?? ""}/invitation/${encodeURIComponent(token)}`;
  const sent = await sendMail({
    to: args.email,
    subject: `Invitation à rejoindre ${args.companyName}`,
    text: `Vous êtes invité(e) à rejoindre ${args.companyName}. Ouvrez ce lien (valable ${INVITATION_DAYS} jours) : ${url}`,
    html: `<p>Vous êtes invité(e) à rejoindre <strong>${escapeHtml(args.companyName)}</strong>.</p><p><a href="${url}">Accepter l'invitation</a> (lien valable ${INVITATION_DAYS} jours)</p>`,
  });
  return { url, emailed: sent };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

async function checkToken(token: string) {
  const [membershipId, secret] = token.split(".");
  if (!membershipId || !secret || !/^[0-9a-f-]{36}$/.test(membershipId)) return null;
  const v = await appDb.verification.findFirst({ where: { identifier: `invite:${membershipId}` } });
  if (!v || v.expiresAt < new Date()) return null;
  const { hash, tenantId } = JSON.parse(v.value) as { hash: string; tenantId: string };
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(sha256(secret), "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { verificationId: v.id, membershipId, tenantId };
}

/** Public info for the invitation page; null if the token is invalid, used or expired. */
export async function getInvitation(token: string) {
  const t = await checkToken(token);
  if (!t) return null;
  return withTenant({ tenantId: t.tenantId, userId: null }, async (tx) => {
    const m = await tx.membership.findUnique({ where: { id: t.membershipId }, include: { user: true } });
    if (!m || m.status !== "INVITED") return null;
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: t.tenantId }, select: { name: true } });
    const hasPassword = (await tx.account.count({ where: { userId: m.userId, providerId: "credential" } })) > 0;
    return { email: m.user.email, companyName: tenant.name, needsPassword: !hasPassword };
  });
}

/**
 * Activates the membership. New users choose a name and password; existing users keep theirs.
 * The token is consumed with DELETE … RETURNING inside the same transaction: single use, race-safe.
 */
export async function acceptInvitation(token: string, input: { name?: string; password?: string }, opts: { sessionUserId?: string | null } = {}) {
  const t = await checkToken(token);
  if (!t) throw new InvitationError("INVALID");
  return withTenant({ tenantId: t.tenantId, userId: null }, async (tx) => {
    const consumed = await tx.$queryRaw<{ id: string }[]>`DELETE FROM verification WHERE id = ${t.verificationId}::uuid RETURNING id`;
    if (consumed.length !== 1) throw new InvitationError("INVALID");
    const m = await tx.membership.findUnique({ where: { id: t.membershipId } });
    if (!m || m.status !== "INVITED") throw new InvitationError("INVALID");

    const hasPassword = (await tx.account.count({ where: { userId: m.userId, providerId: "credential" } })) > 0;
    // An existing account joins a company only with its owner signed in: whoever holds the link cannot attach it.
    if (hasPassword && opts.sessionUserId !== m.userId) throw new InvitationError("LOGIN_REQUIRED");
    if (!hasPassword) {
      if (!input.name || input.name.trim().length < 2) throw new InvitationError("NAME_REQUIRED");
      if (!input.password || input.password.length < PASSWORD_MIN_LENGTH || input.password.length > 128) throw new InvitationError("PASSWORD_REQUIRED");
      await tx.user.update({ where: { id: m.userId }, data: { name: input.name.trim(), emailVerified: true } });
      await tx.account.create({ data: { userId: m.userId, accountId: m.userId, providerId: "credential", password: await hashPassword(input.password) } });
    }
    await tx.membership.update({ where: { id: m.id }, data: { status: "ACTIVE" } });
    await tx.auditLog.create({ data: { tenantId: t.tenantId, userId: m.userId, action: "member.accept", entity: "membership", entityId: m.id } });
    return { userId: m.userId, tenantId: t.tenantId };
  });
}
