import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { getCompanyProfileSpec, updateCompanyProfileSpec, uploadCompanyLogoSpec } from "@/modules/settings/company/specs";
import { readTenantFile } from "@/platform/files/storage";
import { platformDb } from "@/platform/admin/db";
import { adminContext, memberContext } from "../helpers/context";
import { sellerSnapshot } from "@/modules/sales/documents/seller";
import { withTenant } from "@/platform/db/tenant";

let A: Awaited<ReturnType<typeof adminContext>>;
let B: Awaited<ReturnType<typeof adminContext>>;

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a9000000000049454e44ae426082", "hex");

const profile = {
  legalName: "Atlas Distribution SARL", tradeName: "Atlas", legalForm: "SARL",
  ice: "001 525 362 000 088", ifNumber: "40123456", rcNumber: "123456", rcCity: "Casablanca",
  tpNumber: "35123456", cnssNumber: "1234567", capitalMad: "100000.00",
  address: "12 bd Zerktouni", city: "Casablanca", phone: "0522123456", email: "contact@atlas.ma", website: "https://atlas.ma",
};

beforeAll(async () => {
  A = await adminContext();
  B = await adminContext();
});

describe("profil d'entreprise", () => {
  it("l'admin met à jour le profil : valeurs normalisées et audit avant/après", async () => {
    const res = await runAction(updateCompanyProfileSpec, A.ctx, profile);
    expect(res.ok).toBe(true);
    const saved = await platformDb.companyProfile.findUniqueOrThrow({ where: { tenantId: A.tenantId } });
    expect(saved.ice).toBe("001525362000088");
    expect(saved.phone).toBe("+212522123456");
    expect(saved.capitalMad?.toString()).toBe("100000");
    const log = await platformDb.auditLog.findFirstOrThrow({ where: { tenantId: A.tenantId, action: "company.update" } });
    expect(log.before).not.toBeNull();
    expect((log.after as { legalName: string }).legalName).toBe("Atlas Distribution SARL");
  });

  it("basic_user → FORBIDDEN en écriture, mais peut lire", async () => {
    const basic = await memberContext(A.tenantId, "basic_user");
    const w = await runAction(updateCompanyProfileSpec, basic.ctx, profile);
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.error.code).toBe("FORBIDDEN");
    const r = await runAction(getCompanyProfileSpec, basic.ctx, {});
    expect(r.ok && r.data.legalName).toBe("Atlas Distribution SARL");
  });

  it("banque, RIB (24 chiffres, espaces retirés) et message du ticket : enregistrés et figés dans l'instantané vendeur", async () => {
    const res = await runAction(updateCompanyProfileSpec, A.ctx, { ...profile, bankName: "Banque Exemple", rib: "011 780 0000123456789012 34", ticketFooter: "À bientôt chez Atlas !" });
    expect(res.ok).toBe(true);
    const snap = await withTenant(A.ctx, (tx) => sellerSnapshot(tx, A.tenantId));
    expect(snap).toMatchObject({ bankName: "Banque Exemple", rib: "011780000012345678901234", ticketFooter: "À bientôt chez Atlas !" });
  });

  it("RIB : 24 chiffres exigés, et le nom de la banque avec lui ; message du ticket limité à 120 caractères", async () => {
    const short = await runAction(updateCompanyProfileSpec, A.ctx, { ...profile, bankName: "Banque Exemple", rib: "12345" });
    expect(!short.ok && short.error.fieldErrors?.rib).toEqual(["errors.rib_format"]);
    const noBank = await runAction(updateCompanyProfileSpec, A.ctx, { ...profile, rib: "011780000012345678901234" });
    expect(!noBank.ok && noBank.error.fieldErrors?.bankName).toEqual(["errors.bankName_required"]);
    const long = await runAction(updateCompanyProfileSpec, A.ctx, { ...profile, ticketFooter: "x".repeat(121) });
    expect(!long.ok && long.error.fieldErrors?.ticketFooter).toBeTruthy();
  });

  it("ICE invalide → VALIDATION sur le champ ice", async () => {
    const res = await runAction(updateCompanyProfileSpec, A.ctx, { ...profile, ice: "123" });
    expect(!res.ok && res.error.fieldErrors?.ice).toEqual(["errors.ice_length"]);
  });

  it("un logo PNG est enregistré dans l'espace du tenant", async () => {
    const res = await runAction(uploadCompanyLogoSpec, A.ctx, { file: new File([PNG], "logo.png", { type: "image/png" }) });
    expect(res.ok).toBe(true);
    const saved = await platformDb.companyProfile.findUniqueOrThrow({ where: { tenantId: A.tenantId } });
    expect(saved.logoFileKey?.startsWith(`${A.tenantId}/`)).toBe(true);
    const file = await readTenantFile(A.tenantId, saved.logoFileKey!);
    expect(file?.contentType).toBe("image/png");
  });

  it("un logo de 2 Mo est refusé", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    const res = await runAction(uploadCompanyLogoSpec, A.ctx, { file: new File([big], "big.png", { type: "image/png" }) });
    expect(!res.ok && res.error.fieldErrors?.file).toEqual(["errors.fileTooLarge"]);
  });

  it("un SVG ou un faux PNG est refusé", async () => {
    const svg = new File(["<svg onload=alert(1)></svg>"], "x.svg", { type: "image/svg+xml" });
    const fake = new File(["pas une image"], "x.png", { type: "image/png" });
    for (const file of [svg, fake]) {
      const res = await runAction(uploadCompanyLogoSpec, A.ctx, { file });
      expect(!res.ok && res.error.fieldErrors?.file).toEqual(["errors.fileType"]);
    }
  });

  it("le logo du tenant A n'est pas lisible depuis le tenant B", async () => {
    const saved = await platformDb.companyProfile.findUniqueOrThrow({ where: { tenantId: A.tenantId } });
    expect(await readTenantFile(B.tenantId, saved.logoFileKey!)).toBeNull();
    expect(await readTenantFile(B.tenantId, `${B.tenantId}/../${saved.logoFileKey!}`)).toBeNull();
  });
});
