import { beforeAll, describe, expect, it } from "vitest";
import { getPlatformSettings, updatePlatformSettings } from "@/platform/admin/settings";
import { platformDb } from "@/platform/admin/db";
import { createUserFixture } from "../helpers/fixtures";

let adminId: string;
let userId: string;
const valid = {
  legalName: "Plateforme ERP SARL", ice: "001234567000089", taxId: "12345678", rc: "123456", rcCity: "Casablanca",
  tp: "12345678", address: "12 rue Exemple", city: "Casablanca", email: "facturation@example.ma", phone: "0522000000",
  bankName: "Banque Exemple", rib: "011780000012345678901234", invoiceDueDays: "15", graceDays: "7",
};

beforeAll(async () => {
  adminId = (await createUserFixture("platform-settings-admin")).id;
  await platformDb.platformAdmin.create({ data: { userId: adminId } });
  userId = (await createUserFixture("platform-settings-user")).id;
});

const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "OK" : (r.error as { code: string }).code);

describe("profil émetteur de la plateforme", () => {
  it("refuse un utilisateur qui n'est pas Super Admin", async () => {
    expect(code(await updatePlatformSettings(userId, valid))).toBe("FORBIDDEN");
  });

  it("valide l'ICE, le RIB et les délais", async () => {
    const r1 = await updatePlatformSettings(adminId, { ...valid, ice: "00123456700008" });
    expect(!r1.ok && r1.error.fieldErrors?.ice).toBeTruthy();
    const r2 = await updatePlatformSettings(adminId, { ...valid, rib: "0117800000123" });
    expect(!r2.ok && r2.error.fieldErrors?.rib).toBeTruthy();
    const r3 = await updatePlatformSettings(adminId, { ...valid, invoiceDueDays: "0", graceDays: "61" });
    expect(!r3.ok && r3.error.fieldErrors?.invoiceDueDays && r3.error.fieldErrors?.graceDays).toBeTruthy();
  });

  it("enregistre un profil valide et trace la modification au niveau plateforme", async () => {
    expect(code(await updatePlatformSettings(adminId, valid))).toBe("OK");
    const s = await getPlatformSettings();
    expect([s?.legalName, s?.ice, s?.rib, s?.invoiceDueDays, s?.graceDays]).toEqual([valid.legalName, valid.ice, valid.rib, 15, 7]);
    const audit = await platformDb.auditLog.findFirst({ where: { action: "platform_settings.update", userId: adminId }, orderBy: { at: "desc" } });
    expect(audit?.tenantId).toBeNull();
    expect(audit?.after).toMatchObject({ legalName: valid.legalName });
  });
});
