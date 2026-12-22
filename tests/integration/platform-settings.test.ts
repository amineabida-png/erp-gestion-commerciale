import { beforeAll, describe, expect, it } from "vitest";
import { getPlatformSettings, updatePlatformSettings } from "@/platform/admin/settings";
import { platformDb } from "@/platform/admin/db";
import { createUserFixture } from "../helpers/fixtures";

let adminId: string;
let userId: string;
const valid = {
  paymentInstructions: "Virement : RIB 011 780 0000123456789012 34\nWafacash / Cashplus : bénéficiaire Exemple, 0600000000",
  email: "contact@example.ma", phone: "0522000000",
};

beforeAll(async () => {
  adminId = (await createUserFixture("platform-settings-admin")).id;
  await platformDb.platformAdmin.create({ data: { userId: adminId } });
  userId = (await createUserFixture("platform-settings-user")).id;
});

const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);

describe("coordonnées de paiement de la plateforme", () => {
  it("refuse un utilisateur qui n'est pas Super Admin", async () => {
    expect(code(await updatePlatformSettings(userId, valid))).toBe("FORBIDDEN");
  });

  it("valide l'email et le téléphone ; rien n'est obligatoire", async () => {
    const r1 = await updatePlatformSettings(adminId, { ...valid, email: "pas-un-email" });
    expect(!r1.ok && r1.error.fieldErrors?.email).toBeTruthy();
    const r2 = await updatePlatformSettings(adminId, { ...valid, phone: "12" });
    expect(!r2.ok && r2.error.fieldErrors?.phone).toBeTruthy();
    expect(code(await updatePlatformSettings(adminId, { paymentInstructions: "", email: "", phone: "" }))).toBe("OK");
  });

  it("enregistre les instructions et trace la modification au niveau plateforme", async () => {
    expect(code(await updatePlatformSettings(adminId, valid))).toBe("OK");
    const s = await getPlatformSettings();
    expect([s?.paymentInstructions, s?.email]).toEqual([valid.paymentInstructions, valid.email]);
    const audit = await platformDb.auditLog.findFirst({ where: { action: "platform_settings.update", userId: adminId }, orderBy: { at: "desc" } });
    expect(audit?.tenantId).toBeNull();
    expect(audit?.after).toMatchObject({ email: valid.email });
  });
});
