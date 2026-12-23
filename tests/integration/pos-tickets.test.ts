import { beforeAll, describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { closeSessionSpec, getSessionSpec } from "@/modules/cash/specs";
import { archiveProductSpec } from "@/modules/catalog/products/specs";
import { cancelTicketSpec, createTicketSpec, getTicketSpec, invoiceTicketSpec, listStockShortagesSpec, listTicketsSpec, resolveShortageSpec } from "@/modules/pos/specs";
import { getInvoiceBalanceSpec } from "@/modules/sales/payments/specs";
import { salesTransform } from "@/modules/sales/documents/transform";
import { createCustomerSpec } from "@/modules/crm/customers/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg } from "../helpers/sales";
import { posCompany, sale, type Company } from "../helpers/pos";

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

describe("ticket de caisse : annulation, facture, manques", () => {
  it("annulation : remboursement, retour en stock à la valeur de sortie, contre-passation", async () => {
    const C = await posCompany("A1");
    const lv0 = await platformDb.stockLevel.findFirstOrThrow({ where: { tenantId: C.tenantId, productId: C.posProduct } });
    const cash0 = dataOf(await runAction(getSessionSpec, C.ctx, { id: C.sessionId })).expectedAmount;
    const t = dataOf(await runAction(createTicketSpec, C.ctx, sale(C)));
    dataOf(await runAction(cancelTicketSpec, C.ctx, { id: t.id, reason: "Client a changé d'avis" }));
    expect(dataOf(await runAction(getSessionSpec, C.ctx, { id: C.sessionId })).expectedAmount).toBe(cash0);
    const lv = await platformDb.stockLevel.findFirstOrThrow({ where: { tenantId: C.tenantId, productId: C.posProduct } });
    expect([lv.quantity.toFixed(3), lv.value.toFixed(2)]).toEqual([lv0.quantity.toFixed(3), lv0.value.toFixed(2)]);
    const lines = await platformDb.journalLine.findMany({ where: { entry: { tenantId: C.tenantId, sourceId: t.id } } });
    expect(new Set(lines.map((l) => l.entryId)).size).toBe(2);
    const byAccount = new Map<string, Decimal>();
    for (const l of lines) byAccount.set(l.accountCode, (byAccount.get(l.accountCode) ?? new Decimal(0)).plus(l.debit.toString()).minus(l.credit.toString()));
    expect([...byAccount.values()].every((v) => v.isZero())).toBe(true);
    const detail = dataOf(await runAction(getTicketSpec, C.ctx, { id: t.id }));
    expect(detail).toMatchObject({ status: "CANCELLED", cancelReason: "Client a changé d'avis" });
  });

  it("annulation refusée sans motif, deux fois, ou après facturation ; caissier sans droit d'annuler", async () => {
    const t = dataOf(await runAction(createTicketSpec, A.ctx, sale(A)));
    expect(code(await runAction(cancelTicketSpec, A.ctx, { id: t.id, reason: "" }))).toBe("VALIDATION");
    const cashier = await memberContext(A.tenantId, "cashier");
    expect(code(await runAction(cancelTicketSpec, cashier.ctx, { id: t.id, reason: "Erreur" }))).toBe("FORBIDDEN");
    dataOf(await runAction(cancelTicketSpec, A.ctx, { id: t.id, reason: "Erreur de caisse" }));
    expect(msg(await runAction(cancelTicketSpec, A.ctx, { id: t.id, reason: "Encore" }))).toBe("errors.pos_already_cancelled");
    expect(msg(await runAction(invoiceTicketSpec, A.ctx, { id: t.id, customerId: A.customer }))).toBe("errors.pos_ticket_cancelled");
    const t2 = dataOf(await runAction(createTicketSpec, A.ctx, sale(A)));
    dataOf(await runAction(invoiceTicketSpec, A.ctx, { id: t2.id, customerId: A.customer }));
    expect(msg(await runAction(cancelTicketSpec, A.ctx, { id: t2.id, reason: "Erreur" }))).toBe("errors.pos_ticket_invoiced");
  });

  it("facture depuis un ticket : FA validée, mêmes totaux, réglée, sans écriture VT, avoir refusé", async () => {
    const company = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "COMPANY", name: "Atlas SARL", ice: "001525487000088", billingAddress: "5 bd Zerktouni", billingCity: "Casablanca" })).id;
    const t = dataOf(await runAction(createTicketSpec, A.ctx, sale(A, { cashAmount: "40.00", cardAmount: "200.00", cashReceived: "40.10" })));
    const inv = dataOf(await runAction(invoiceTicketSpec, A.ctx, { id: t.id, customerId: company }));
    expect(inv.number).toMatch(/^FA-\d{4}-\d{5}$/);
    const d = await platformDb.salesDocument.findUniqueOrThrow({ where: { id: inv.invoiceId }, include: { lines: true, vatTotals: true } });
    expect(d).toMatchObject({ type: "INVOICE", status: "VALIDATED", posTicketId: t.id, paymentMode: "ESPECES_CARTE" });
    expect([d.totalHt.toFixed(2), d.totalVat.toFixed(2), d.totalTtc.toFixed(2)]).toEqual(["200.00", "40.00", "240.00"]);
    expect((d.customerSnapshot as { ice: string }).ice).toBe("001525487000088");
    expect(await platformDb.journalEntry.count({ where: { sourceId: inv.invoiceId } })).toBe(0);
    expect(dataOf(await runAction(getInvoiceBalanceSpec, A.ctx, { id: inv.invoiceId }))).toMatchObject({ remaining: "0.00", status: "PAID" });
    expect(msg(await runAction(invoiceTicketSpec, A.ctx, { id: t.id, customerId: company }))).toBe("errors.pos_already_invoiced");
    expect(msg(await runAction(salesTransform.CREDIT_NOTE, A.ctx, { sourceId: inv.invoiceId }))).toBe("errors.pos_invoice_no_credit_note");
    const list = dataOf(await runAction(listTicketsSpec, A.ctx, { page: 1 }));
    expect(list.rows.find((r) => r.id === t.id)).toMatchObject({ invoiceNumber: inv.number });
  });

  it("manques : listés puis marqués régularisés", async () => {
    const C = await posCompany("M1");
    const t = dataOf(await runAction(createTicketSpec, C.ctx, sale(C, { lines: [{ productId: C.posProduct, quantity: "11", discountPercent: "0" }], cashAmount: "1320.00", cashReceived: "1400" })));
    const rows = dataOf(await runAction(listStockShortagesSpec, C.ctx, {}));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ticketNumber: t.number, reference: "STY-01", shortage: "1.000" });
    dataOf(await runAction(resolveShortageSpec, C.ctx, { lineId: rows[0].lineId }));
    expect(dataOf(await runAction(listStockShortagesSpec, C.ctx, {}))).toEqual([]);
    expect(msg(await runAction(resolveShortageSpec, C.ctx, { lineId: rows[0].lineId }))).toBe("errors.notFound");
  });
});
