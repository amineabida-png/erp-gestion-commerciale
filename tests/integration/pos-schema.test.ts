import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { withTenant } from "@/platform/db/tenant";
import { createRegisterSpec, openSessionSpec } from "@/modules/cash/specs";
import { dataOf, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
let B: Awaited<ReturnType<typeof salesCompany>>;
let registerId: string;
let sessionId: string;

beforeAll(async () => {
  A = await salesCompany();
  B = await salesCompany();
  registerId = dataOf(await runAction(createRegisterSpec, A.ctx, { code: "PS", name: "Caisse schéma" })).id;
  sessionId = dataOf(await runAction(openSessionSpec, A.ctx, { registerId, openingAmount: "0" })).id;
});

/** A raw ticket written by the platform role (bypasses the service: only the database rules are under test). */
async function rawTicket(seq: number) {
  const fy = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: A.tenantId, status: "OPEN" } });
  return platformDb.posTicket.create({
    data: {
      id: randomUUID(), tenantId: A.tenantId, registerId, sessionId, fiscalYearId: fy.id, number: `TK-PS-2026-${String(seq).padStart(6, "0")}`, seq,
      soldAt: new Date(), totalHt: "100", totalVat: "20", totalTtc: "120", cashAmount: "120", cardAmount: "0", stampAmount: "0.30",
      cashReceived: "200", changeGiven: "79.70", sellerSnapshot: {},
    },
  });
}

describe("tickets de caisse : règles de la base", () => {
  it("RLS : l'entreprise B ne lit pas les tickets de A", async () => {
    const t = await rawTicket(1);
    const seen = await withTenant({ tenantId: B.tenantId, userId: null }, (tx) => tx.posTicket.findMany({ where: { id: t.id } }));
    expect(seen).toEqual([]);
    const own = await withTenant({ tenantId: A.tenantId, userId: null }, (tx) => tx.posTicket.findMany({ where: { id: t.id } }));
    expect(own).toHaveLength(1);
  });

  it("un ticket validé ne se modifie pas et ne se supprime pas", async () => {
    const t = await rawTicket(2);
    await expect(platformDb.posTicket.update({ where: { id: t.id }, data: { totalTtc: "1" } })).rejects.toThrow();
    await expect(platformDb.posTicket.delete({ where: { id: t.id } })).rejects.toThrow();
  });

  it("un ticket passe une fois à annulé, puis plus rien ne change", async () => {
    const t = await rawTicket(3);
    await platformDb.posTicket.update({ where: { id: t.id }, data: { status: "CANCELLED", cancelReason: "Erreur de saisie", cancelledAt: new Date() } });
    await expect(platformDb.posTicket.update({ where: { id: t.id }, data: { cancelReason: "autre" } })).rejects.toThrow();
  });
});
