import { afterAll, describe, expect, it } from "vitest";
import { platformDb } from "@/platform/admin/db";
import { isPlatformAdmin } from "@/platform/admin/guard";
import { validateRule } from "@/platform/admin/fiscal";
import { getApplicableVatRates, listTaxesSpec } from "@/platform/fiscal/rates";
import { withTenant } from "@/platform/db/tenant";
import { runAction } from "@/platform/actions/define-action";
import { createUserFixture } from "../helpers/fixtures";
import { adminContext } from "../helpers/context";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const label = { fr: "Test", ar: "Test", en: "Test" };

async function platformAdmin() {
  const user = await createUserFixture();
  await platformDb.platformAdmin.create({ data: { userId: user.id } });
  return user;
}

afterAll(async () => {
  await platformDb.taxRule.deleteMany({ where: { code: { startsWith: "TESTVAT_" } } });
});

describe("référentiel fiscal", () => {
  it("un utilisateur ordinaire n'est pas Super Admin", async () => {
    const { userId } = await adminContext();
    expect(await isPlatformAdmin(userId)).toBe(false);
    const admin = await platformAdmin();
    expect(await isPlatformAdmin(admin.id)).toBe(true);
  });

  it("validateRule refuse une validation sans source, et un non-Super Admin", async () => {
    const admin = await platformAdmin();
    const rule = await platformDb.taxRule.create({ data: { code: "TESTVAT_V", ratePercent: "20", label, effectiveFrom: d("2026-01-01") } });

    const noUrl = await validateRule(admin.id, { kind: "tax", id: rule.id, sourceRef: "CGI 2026 art. 99", sourceUrl: "", verifiedBy: "Expert X" });
    expect(noUrl.ok).toBe(false);
    if (!noUrl.ok) {
      expect(noUrl.error.code).toBe("VALIDATION");
      expect(noUrl.error.fieldErrors?.sourceUrl).toBeDefined();
    }

    const { userId } = await adminContext();
    const notAdmin = await validateRule(userId, { kind: "tax", id: rule.id, sourceRef: "CGI 2026 art. 99", sourceUrl: "https://www.tax.gov.ma/", verifiedBy: "Expert X" });
    expect(notAdmin.ok).toBe(false);
    if (!notAdmin.ok) expect(notAdmin.error.code).toBe("FORBIDDEN");

    const ok = await validateRule(admin.id, { kind: "tax", id: rule.id, sourceRef: "CGI 2026 art. 99", sourceUrl: "https://www.tax.gov.ma/", verifiedBy: "Expert X" });
    expect(ok.ok).toBe(true);
    const after = await platformDb.taxRule.findUniqueOrThrow({ where: { id: rule.id } });
    expect(after.status).toBe("VALIDATED");
    expect(after.verifiedBy).toBe("Expert X");
    expect(after.verifiedAt).not.toBeNull();
  });

  it("getApplicableVatRates ne renvoie que les règles en vigueur à la date donnée", async () => {
    await platformDb.taxRule.createMany({
      data: [
        { code: "TESTVAT_OLD", ratePercent: "14", label, effectiveFrom: d("2020-01-01"), effectiveTo: d("2025-12-31") },
        { code: "TESTVAT_NOW", ratePercent: "20", label, effectiveFrom: d("2026-01-01") },
        { code: "TESTVAT_FUT", ratePercent: "18", label, effectiveFrom: d("2027-01-01") },
        { code: "TESTVAT_RET", ratePercent: "7", label, effectiveFrom: d("2026-01-01"), status: "RETIRED" },
      ],
    });
    const { ctx } = await adminContext();
    const codes = (await withTenant(ctx, (tx) => getApplicableVatRates(tx, d("2026-06-01"))))
      .map((r) => r.code)
      .filter((c) => c.startsWith("TESTVAT_"));
    expect(codes).toContain("TESTVAT_NOW");
    expect(codes).not.toContain("TESTVAT_OLD");
    expect(codes).not.toContain("TESTVAT_FUT");
    expect(codes).not.toContain("TESTVAT_RET");
    const end2025 = (await withTenant(ctx, (tx) => getApplicableVatRates(tx, d("2025-12-31")))).map((r) => r.code);
    expect(end2025).toContain("TESTVAT_OLD");
    expect(end2025).not.toContain("TESTVAT_NOW");
  });

  it("l'écran des taxes signale les règles non validées", async () => {
    const { ctx } = await adminContext();
    const res = await runAction(listTaxesSpec, ctx, {});
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.vat.some((r) => r.code === "TESTVAT_NOW")).toBe(true);
      expect(res.data.anyUnverified).toBe(res.data.vat.some((r) => r.status === "UNVERIFIED") || res.data.stamp.some((r) => r.status === "UNVERIFIED"));
    }
  });
});
