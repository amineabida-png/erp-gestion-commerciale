import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { platformDb } from "@/platform/admin/db";
import { changePassword, updateProfile } from "@/platform/auth/account";
import { createUserFixture } from "../helpers/fixtures";

type R = { ok: boolean } & Record<string, unknown>;
const code = (r: R) => (r.ok ? "OK" : (r.error as { code: string }).code);
const fields = (r: R) => (r.ok ? {} : ((r.error as { fieldErrors?: Record<string, string[]> }).fieldErrors ?? {}));

async function userWithPassword(password: string) {
  const u = await createUserFixture();
  await platformDb.account.create({ data: { userId: u.id, accountId: u.id, providerId: "credential", password: await hashPassword(password) } });
  const session = (token: string) => platformDb.session.create({ data: { userId: u.id, token, expiresAt: new Date(Date.now() + 86_400_000) } });
  const current = await session(randomUUID());
  const other = await session(randomUUID());
  return { u, current, other };
}

describe("Mon compte", () => {
  it("modifie le nom et la langue ; refuse un nom vide et une langue inconnue", async () => {
    const u = await createUserFixture();
    expect(code(await updateProfile(u.id, { name: "Nadia Benali", locale: "ar" }))).toBe("OK");
    expect(await platformDb.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ name: "Nadia Benali", locale: "ar" });
    expect(code(await updateProfile(u.id, { name: " ", locale: "fr" }))).toBe("VALIDATION");
    expect(code(await updateProfile(u.id, { name: "Nadia", locale: "es" }))).toBe("VALIDATION");
  });

  it("change le mot de passe : l'actuel est exigé, les autres sessions sont fermées, la session courante reste, trace au journal", async () => {
    const { u, current, other } = await userWithPassword("Ancien-MotDePasse-1");
    const wrong = await changePassword(u.id, current.id, { currentPassword: "faux-mot-de-passe", newPassword: "Nouveau-MotDePasse-2", confirmPassword: "Nouveau-MotDePasse-2" });
    expect(fields(wrong).currentPassword).toEqual(["errors.current_password_wrong"]);
    const short = await changePassword(u.id, current.id, { currentPassword: "Ancien-MotDePasse-1", newPassword: "court", confirmPassword: "court" });
    expect(fields(short).newPassword).toBeTruthy();
    const mismatch = await changePassword(u.id, current.id, { currentPassword: "Ancien-MotDePasse-1", newPassword: "Nouveau-MotDePasse-2", confirmPassword: "Autre-MotDePasse-3" });
    expect(fields(mismatch).confirmPassword).toEqual(["errors.password_mismatch"]);

    expect(code(await changePassword(u.id, current.id, { currentPassword: "Ancien-MotDePasse-1", newPassword: "Nouveau-MotDePasse-2", confirmPassword: "Nouveau-MotDePasse-2" }))).toBe("OK");
    const acc = await platformDb.account.findFirstOrThrow({ where: { userId: u.id, providerId: "credential" } });
    expect(await verifyPassword({ hash: acc.password!, password: "Nouveau-MotDePasse-2" })).toBe(true);
    const sessions = await platformDb.session.findMany({ where: { userId: u.id } });
    expect(sessions.map((s) => s.id)).toEqual([current.id]);
    expect(sessions.find((s) => s.id === other.id)).toBeUndefined();
    const log = await platformDb.auditLog.findFirst({ where: { userId: u.id, action: "account.password_change" } });
    expect(log?.tenantId).toBeNull();
    expect(JSON.stringify(log)).not.toContain("Nouveau-MotDePasse-2");
  });

  it("compte sans mot de passe (invitation non acceptée) : refusé", async () => {
    const u = await createUserFixture();
    expect(code(await changePassword(u.id, null, { currentPassword: "x".repeat(10), newPassword: "Nouveau-MotDePasse-2", confirmPassword: "Nouveau-MotDePasse-2" }))).toBe("VALIDATION");
  });
});
