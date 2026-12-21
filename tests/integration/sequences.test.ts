import { beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "@/platform/db/tenant";
import { nextNumber, seedDefaultSequences } from "@/platform/sequences/sequences";
import { platformDb } from "@/platform/admin/db";
import { createTenantFixture } from "../helpers/fixtures";

let T: Awaited<ReturnType<typeof createTenantFixture>>;
let fyId: string;
const ctx = () => ({ tenantId: T.tenant.id, userId: null });
const date = new Date("2026-05-10T10:00:00Z");

beforeAll(async () => {
  T = await createTenantFixture("SEQ");
  const fy = await platformDb.fiscalYear.create({
    data: { tenantId: T.tenant.id, code: "2026", startDate: new Date("2026-01-01"), endDate: new Date("2026-12-31") },
  });
  fyId = fy.id;
  await withTenant(ctx(), (tx) => seedDefaultSequences(tx, T.tenant.id, fyId));
});

describe("nextNumber", () => {
  it("100 appels concurrents donnent 100 numéros distincts de 1 à 100, sans trou", async () => {
    const results = await Promise.all(
      Array.from({ length: 100 }, () =>
        withTenant(ctx(), (tx) => nextNumber(tx, { docType: "INVOICE", fiscalYearId: fyId, date })),
      ),
    );
    const seqs = results.map((r) => Number(r.split("-").pop())).sort((a, b) => a - b);
    expect(new Set(results).size).toBe(100);
    expect(seqs).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  });

  it("une transaction annulée ne consomme pas le numéro", async () => {
    const first = await withTenant(ctx(), (tx) => nextNumber(tx, { docType: "QUOTE", fiscalYearId: fyId, date }));
    await expect(
      withTenant(ctx(), async (tx) => {
        await nextNumber(tx, { docType: "QUOTE", fiscalYearId: fyId, date });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    const next = await withTenant(ctx(), (tx) => nextNumber(tx, { docType: "QUOTE", fiscalYearId: fyId, date }));
    expect(Number(next.split("-").pop())).toBe(Number(first.split("-").pop()) + 1);
  });

  it("les séries par agence sont indépendantes", async () => {
    await withTenant(ctx(), (tx) =>
      tx.documentSequence.create({
        data: {
          tenantId: T.tenant.id, docType: "INVOICE", fiscalYearId: fyId, branchId: T.branch.id,
          branchKey: T.branch.id, format: "FA-{BRANCH}-{YYYY}-{SEQ:5}",
        },
      }),
    );
    const n = await withTenant(ctx(), (tx) =>
      nextNumber(tx, { docType: "INVOICE", fiscalYearId: fyId, branchId: T.branch.id, date }),
    );
    expect(n).toBe("FA-SIEGE-2026-00001");
  });

  it("une séquence absente lève une erreur explicite", async () => {
    await expect(
      withTenant(ctx(), (tx) => nextNumber(tx, { docType: "TICKET", fiscalYearId: fyId, branchId: T.branch.id, date })),
    ).rejects.toThrow(/séquence/i);
  });
});
