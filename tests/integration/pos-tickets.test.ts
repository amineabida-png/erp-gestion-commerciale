import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createProductSpec } from "@/modules/catalog/products/specs";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { recordStockEntrySpec, setStockWarehouseSpec } from "@/modules/inventory/specs";
import { closeSessionSpec, createRegisterSpec, getSessionSpec, openSessionSpec } from "@/modules/cash/specs";
import { archiveProductSpec } from "@/modules/catalog/products/specs";
import { createTicketSpec } from "@/modules/pos/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany } from "../helpers/sales";

type Company = Awaited<ReturnType<typeof posCompany>>;

/** A company selling at the counter: tracked warehouse, a 100 DH HT product (VAT 20 %) with 10 in stock at 60, an open session. */
async function posCompany(registerCode = "C1") {
  const A = await salesCompany();
  const wh = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "MAG", name: "Magasin" })).id;
  dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: wh }));
  const product = dataOf(await runAction(createProductSpec, A.ctx, { kind: "STOCK", reference: "STY-01", name: "Stylo bleu", barcode: "6111000000017", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "100" })).id;
  dataOf(await runAction(recordStockEntrySpec, A.ctx, { kind: "OPENING", productId: product, quantity: "10", unitCost: "60" }));
  const registerId = dataOf(await runAction(createRegisterSpec, A.ctx, { code: registerCode, name: "Comptoir" })).id;
  const sessionId = dataOf(await runAction(openSessionSpec, A.ctx, { registerId, openingAmount: "100" })).id;
  return { ...A, warehouse: wh, posProduct: product, registerId, sessionId };
}

const sale = (C: Company, over: Record<string, unknown> = {}) => ({
  id: randomUUID(), sessionId: C.sessionId, lines: [{ productId: C.posProduct, quantity: "2", discountPercent: "0" }],
  cashAmount: "240.00", cardAmount: "0", cashReceived: "300", ...over,
});

let A: Company;
beforeAll(async () => { A = await posCompany(); });

describe("ticket de caisse : enregistrement", () => {
  it("ticket en espèces : numéro TK-{CODE}-AAAA-000001, totaux, timbre, caisse, stock, écriture CA", async () => {
    const year = new Date().getFullYear();
    const before = dataOf(await runAction(getSessionSpec, A.ctx, { id: A.sessionId })).expectedAmount;
    const t = dataOf(await runAction(createTicketSpec, A.ctx, sale(A)));
    expect(t.number).toBe(`TK-C1-${year}-000001`);
    const row = await platformDb.posTicket.findUniqueOrThrow({ where: { id: t.id }, include: { lines: true, vatTotals: true } });
    expect([row.totalHt.toFixed(2), row.totalVat.toFixed(2), row.totalTtc.toFixed(2), row.stampAmount.toFixed(2), row.changeGiven.toFixed(2)])
      .toEqual(["200.00", "40.00", "240.00", "0.60", "59.40"]);
    expect(row.lines[0]).toMatchObject({ reference: "STY-01", description: "Stylo bleu" });
    expect(row.vatTotals.map((v) => [v.vatCode, v.baseHt.toFixed(2), v.vatAmount.toFixed(2)])).toEqual([["VAT_20", "200.00", "40.00"]]);
    const after = dataOf(await runAction(getSessionSpec, A.ctx, { id: A.sessionId }));
    expect(new Decimal(after.expectedAmount).minus(before).toFixed(2)).toBe("240.60");
    expect(after.movements.at(-1)).toMatchObject({ kind: "POS_SALE", amount: "240.60" });
    const lv = await platformDb.stockLevel.findFirstOrThrow({ where: { tenantId: A.tenantId, productId: A.posProduct } });
    expect([lv.quantity.toFixed(3), lv.value.toFixed(2)]).toEqual(["8.000", "480.00"]);
    const entry = await platformDb.journalEntry.findFirstOrThrow({ where: { tenantId: A.tenantId, sourceType: "POS_TICKET", sourceId: t.id }, include: { lines: { orderBy: { position: "asc" } } } });
    expect(entry.journal).toBe("CA");
    expect(entry.lines.map((l) => [l.accountCode, l.debit.toFixed(2), l.credit.toFixed(2)])).toEqual([
      ["5161", "240.60", "0.00"], ["7111", "0.00", "200.00"], ["4455", "0.00", "40.00"], ["4457", "0.00", "0.60"],
    ]);
    const t2 = dataOf(await runAction(createTicketSpec, A.ctx, sale(A)));
    expect(t2.number).toBe(`TK-C1-${year}-000002`);
  });

  it("paiement mixte : 5161 pour les espèces et le timbre, 5141 pour la carte", async () => {
    const t = dataOf(await runAction(createTicketSpec, A.ctx, sale(A, { lines: [{ productId: A.posProduct, quantity: "1", discountPercent: "0" }], cashAmount: "20.00", cardAmount: "100.00", cashReceived: "20.05", cardReference: "AUT-4471" })));
    const entry = await platformDb.journalEntry.findFirstOrThrow({ where: { sourceType: "POS_TICKET", sourceId: t.id }, include: { lines: { orderBy: { position: "asc" } } } });
    expect(entry.lines.map((l) => [l.accountCode, l.debit.toFixed(2), l.credit.toFixed(2)])).toEqual([
      ["5161", "20.05", "0.00"], ["5141", "100.00", "0.00"], ["7111", "0.00", "100.00"], ["4455", "0.00", "20.00"], ["4457", "0.00", "0.05"],
    ]);
  });

  it("même identifiant envoyé deux fois en parallèle : un seul ticket", async () => {
    const input = sale(A);
    const [r1, r2] = await Promise.all([runAction(createTicketSpec, A.ctx, input), runAction(createTicketSpec, A.ctx, input)]);
    const d1 = dataOf(r1), d2 = dataOf(r2);
    expect(d1.number).toBe(d2.number);
    expect([d1.replayed, d2.replayed].sort()).toEqual([false, true]);
    expect(await platformDb.posTicket.count({ where: { id: input.id } })).toBe(1);
    expect(await platformDb.cashMovement.count({ where: { posTicketId: input.id } })).toBe(1);
    expect(await platformDb.journalEntry.count({ where: { sourceType: "POS_TICKET", sourceId: input.id } })).toBe(1);
  });

  it("stock insuffisant : vente gardée, manque noté, niveau = somme des mouvements", async () => {
    const C = await posCompany("C9");
    const t = dataOf(await runAction(createTicketSpec, C.ctx, sale(C, { lines: [{ productId: C.posProduct, quantity: "13", discountPercent: "0" }], cashAmount: "1560.00", cashReceived: "1563.90" })));
    const line = await platformDb.posTicketLine.findFirstOrThrow({ where: { ticketId: t.id } });
    expect(line.stockShortage.toFixed(3)).toBe("3.000");
    const lv = await platformDb.stockLevel.findFirstOrThrow({ where: { tenantId: C.tenantId, productId: C.posProduct } });
    expect([lv.quantity.toFixed(3), lv.value.toFixed(2)]).toEqual(["0.000", "0.00"]);
    const moves = await platformDb.stockMove.findMany({ where: { tenantId: C.tenantId, productId: C.posProduct } });
    const sum = moves.reduce((a, m) => (["OPENING", "RECEIPT", "ADJUSTMENT_IN", "DELIVERY_CANCEL", "RETURN_IN", "POS_CANCEL"].includes(m.kind) ? a.plus(m.quantity.toString()) : a.minus(m.quantity.toString())), new Decimal(0));
    expect(sum.toFixed(3)).toBe(lv.quantity.toFixed(3));
  });

  it("session fermée, session d'une autre entreprise, produit archivé, paiement faux → refus", async () => {
    const C = await posCompany("C8");
    expect(msg(await runAction(createTicketSpec, A.ctx, sale(A, { sessionId: C.sessionId })))).toBe("errors.notFound");
    dataOf(await runAction(archiveProductSpec, C.ctx, { id: C.posProduct }));
    expect(msg(await runAction(createTicketSpec, C.ctx, sale(C)))).toBe("errors.pos_product_unavailable");
    expect(msg(await runAction(createTicketSpec, A.ctx, sale(A, { cashAmount: "200.00" })))).toBe("errors.pos_payment_mismatch");
    dataOf(await runAction(closeSessionSpec, C.ctx, { sessionId: C.sessionId, countedAmount: "100" }));
    expect(msg(await runAction(createTicketSpec, C.ctx, sale(C)))).toBe("errors.cash_session_closed");
  });

  it("caissier : vend ; commercial : refusé", async () => {
    const cashier = await memberContext(A.tenantId, "cashier");
    expect(code(await runAction(createTicketSpec, cashier.ctx, sale(A)))).toBe("OK");
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(createTicketSpec, rep.ctx, sale(A)))).toBe("FORBIDDEN");
  });
});
