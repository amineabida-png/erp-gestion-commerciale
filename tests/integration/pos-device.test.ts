import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { closeSessionSpec, updateRegisterSpec } from "@/modules/cash/specs";
import { updateProductSpec } from "@/modules/catalog/products/specs";
import { bootstrapPosSpec, releaseDeviceSpec, syncTicketSpec } from "@/modules/pos/specs";
import { code, dataOf, msg } from "../helpers/sales";
import { posCompany, type Company } from "../helpers/pos";

let A: Company;
const dev1 = randomUUID();
const dev2 = randomUUID();
const year = () => new Date().getFullYear();

/** A ticket as the device sends it: price and VAT from the downloaded catalogue, its own number. */
const deviceTicket = (C: Company, deviceId: string, seq: number, over: Record<string, unknown> = {}) => ({
  id: randomUUID(), sessionId: C.sessionId, soldAt: new Date().toISOString(), deviceId, seq,
  lines: [{ productId: C.posProduct, quantity: "1", discountPercent: "0", unitPriceHt: "100.00", vatCode: "VAT_20", vatRate: "20.00" }],
  cashAmount: "120.00", cardAmount: "0", cashReceived: "120.30", ...over,
});

beforeAll(async () => {
  A = await posCompany("H1");
  dataOf(await runAction(updateRegisterSpec, A.ctx, { id: A.registerId, name: "Comptoir", active: true, offlineAllowed: true }));
});

describe("poste de vente hors connexion", () => {
  it("liaison : premier poste lié, second refusé, libération auditée puis second accepté", async () => {
    const b1 = dataOf(await runAction(bootstrapPosSpec, A.ctx, { registerId: A.registerId, deviceId: dev1 }));
    expect(b1).toMatchObject({ register: { code: "H1", offlineAllowed: true }, session: { id: A.sessionId }, nextSeq: 1, stamp: { ratePercent: "0.25" } });
    expect(b1.products.find((p) => p.id === A.posProduct)).toMatchObject({ barcode: "6111000000017", salePriceHt: "100.00", vatRate: "20.00", priceTtc: "120.00" });
    expect(msg(await runAction(bootstrapPosSpec, A.ctx, { registerId: A.registerId, deviceId: dev2 }))).toBe("errors.pos_device_mismatch");
    dataOf(await runAction(releaseDeviceSpec, A.ctx, { sessionId: A.sessionId }));
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, action: "pos.device_release" } })).toBe(1);
    dataOf(await runAction(bootstrapPosSpec, A.ctx, { registerId: A.registerId, deviceId: dev2 }));
    // Back to the first device for the next tests.
    dataOf(await runAction(releaseDeviceSpec, A.ctx, { sessionId: A.sessionId }));
    dataOf(await runAction(bootstrapPosSpec, A.ctx, { registerId: A.registerId, deviceId: dev1 }));
  });

  it("série du poste : seq 1 puis 2 acceptés ; seq 4 refusé (attendu 3) ; même id rejoué → replayed", async () => {
    const t1 = deviceTicket(A, dev1, 1);
    expect(dataOf(await runAction(syncTicketSpec, A.ctx, t1))).toMatchObject({ number: `TK-H1-${year()}-000001`, replayed: false });
    expect(dataOf(await runAction(syncTicketSpec, A.ctx, deviceTicket(A, dev1, 2))).number).toBe(`TK-H1-${year()}-000002`);
    const gap = await runAction(syncTicketSpec, A.ctx, deviceTicket(A, dev1, 4));
    expect(msg(gap)).toBe("errors.pos_sequence_gap");
    expect(!gap.ok && gap.error.fieldErrors?.expected).toEqual(["3"]);
    expect(dataOf(await runAction(syncTicketSpec, A.ctx, t1))).toMatchObject({ number: `TK-H1-${year()}-000001`, replayed: true });
    const row = await platformDb.posTicket.findUniqueOrThrow({ where: { id: t1.id } });
    expect([row.offline, row.deviceId]).toEqual([true, dev1]);
  });

  it("seq déjà prise par un autre identifiant → pos_sequence_gap, rien d'enregistré", async () => {
    const t = deviceTicket(A, dev1, 2);
    expect(msg(await runAction(syncTicketSpec, A.ctx, t))).toBe("errors.pos_sequence_gap");
    expect(await platformDb.posTicket.count({ where: { id: t.id } })).toBe(0);
  });

  it("vente hors connexion au prix du catalogue téléchargé même si le prix a changé depuis", async () => {
    dataOf(await runAction(updateProductSpec, A.ctx, { id: A.posProduct, kind: "STOCK", reference: "STY-01", name: "Stylo bleu", barcode: "6111000000017", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "150" }));
    const t = dataOf(await runAction(syncTicketSpec, A.ctx, deviceTicket(A, dev1, 3)));
    const row = await platformDb.posTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.totalTtc.toFixed(2)).toBe("120.00");
  });

  it("soldAt invalide refusé (avant l'ouverture de la session, ou dans le futur)", async () => {
    expect(msg(await runAction(syncTicketSpec, A.ctx, deviceTicket(A, dev1, 4, { soldAt: "2020-01-01T10:00:00Z" })))).toBe("errors.pos_sold_at_invalid");
    expect(msg(await runAction(syncTicketSpec, A.ctx, deviceTicket(A, dev1, 4, { soldAt: new Date(Date.now() + 3_600_000).toISOString() })))).toBe("errors.pos_sold_at_invalid");
  });

  it("TVA envoyée par le poste : taux ou code différent du produit et des taux en vigueur refusé", async () => {
    const line = { productId: A.posProduct, quantity: "1", discountPercent: "0", unitPriceHt: "100.00" };
    const zero = deviceTicket(A, dev1, 4, { lines: [{ ...line, vatCode: "VAT_20", vatRate: "0" }], cashAmount: "100.00", cashReceived: "100.25" });
    expect(msg(await runAction(syncTicketSpec, A.ctx, zero))).toBe("errors.pos_vat_mismatch");
    const other = deviceTicket(A, dev1, 4, { lines: [{ ...line, vatCode: "VAT_10", vatRate: "10.00" }], cashAmount: "110.00", cashReceived: "110.28" });
    expect(msg(await runAction(syncTicketSpec, A.ctx, other))).toBe("errors.pos_vat_mismatch");
  });

  it("caisse en ligne : envoi d'un poste refusé ; passage en ligne refusé tant qu'un poste est lié", async () => {
    const C = await posCompany("L1");
    expect(msg(await runAction(syncTicketSpec, C.ctx, deviceTicket(C, dev1, 1)))).toBe("errors.pos_offline_not_allowed");
    expect(dataOf(await runAction(bootstrapPosSpec, C.ctx, { registerId: C.registerId, deviceId: dev1 })).nextSeq).toBeNull();
    expect(msg(await runAction(updateRegisterSpec, A.ctx, { id: A.registerId, name: "Comptoir", active: true, offlineAllowed: false }))).toBe("errors.pos_register_bound");
  });

  it("clôture : refusée hors du poste lié, acceptée depuis lui", async () => {
    expect(msg(await runAction(closeSessionSpec, A.ctx, { sessionId: A.sessionId, countedAmount: "460.90" }))).toBe("errors.pos_close_from_device");
    expect(msg(await runAction(closeSessionSpec, A.ctx, { sessionId: A.sessionId, countedAmount: "460.90", deviceId: dev2 }))).toBe("errors.pos_close_from_device");
    expect(code(await runAction(closeSessionSpec, A.ctx, { sessionId: A.sessionId, countedAmount: "460.90", deviceId: dev1 }))).toBe("OK");
  });
});
