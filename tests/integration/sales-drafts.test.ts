import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { createCustomerSpec, archiveCustomerSpec } from "@/modules/crm/customers/specs";
import { createProductSpec, archiveProductSpec } from "@/modules/catalog/products/specs";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { adminContext, memberContext } from "../helpers/context";
import { ensureFiscalVatRules } from "../helpers/fixtures";

type R = { ok: boolean; error?: { code: string; fieldErrors?: Record<string, string[]> } };
const code = (r: R) => (r.ok ? "OK" : r.error!.code);
const field = (r: R, f: string) => r.error?.fieldErrors?.[f]?.[0];
const dataOf = <T,>(r: { ok: true; data: T } | { ok: false }) => {
  if (!r.ok) throw new Error(`échec inattendu : ${JSON.stringify(r)}`);
  return r.data;
};

let A: Awaited<ReturnType<typeof adminContext>>;
let B: Awaited<ReturnType<typeof adminContext>>;
let customerA: string, customerB: string, productA: string, productB: string;
const inv = salesSpecs.INVOICE;
const quote = salesSpecs.QUOTE;
const line = (over: Record<string, unknown> = {}) => ({ description: "Prestation", unit: "UNIT", quantity: "2", unitPriceHt: "100,00", discountPercent: "0", vatCode: "VAT_20", ...over });
const draft = (over: Record<string, unknown> = {}) => ({ customerId: customerA, date: "2026-12-22", paymentMode: "VIREMENT", lines: [line()], ...over });

beforeAll(async () => {
  await ensureFiscalVatRules();
  A = await adminContext();
  B = await adminContext();
  customerA = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Client A" })).id;
  customerB = dataOf(await runAction(createCustomerSpec, B.ctx, { kind: "INDIVIDUAL", name: "Client B" })).id;
  const p = { kind: "STOCK", name: "Vis", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "1,50", purchasePriceHt: "0,80" };
  productA = dataOf(await runAction(createProductSpec, A.ctx, { ...p, reference: "VIS-A" })).id;
  productB = dataOf(await runAction(createProductSpec, B.ctx, { ...p, reference: "VIS-B" })).id;
});

describe("documents de vente : brouillons", () => {
  it("un brouillon est créé sans numéro, avec des totaux calculés par le serveur", async () => {
    const { id } = dataOf(await runAction(inv.createDraft, A.ctx, draft({ lines: [line(), line({ quantity: "1", unitPriceHt: "50", vatCode: "VAT_10" })], totalTtc: "1" })));
    const d = dataOf(await runAction(inv.get, A.ctx, { id }));
    expect(d).toMatchObject({ type: "INVOICE", status: "DRAFT", number: null, totalHt: "250.00", totalVat: "45.00", totalTtc: "295.00", paymentMode: "VIREMENT" });
    expect(d.lines.map((l) => [l.position, l.lineHt, l.vatRate])).toEqual([[1, "200.00", "20.00"], [2, "50.00", "10.00"]]);
    expect(d.vatTotals.map((v) => [v.vatCode, v.vatAmount])).toEqual([["VAT_20", "40.00"], ["VAT_10", "5.00"]]);
  });

  it("une ligne liée à un produit est acceptée ; le prix d'achat n'est jamais renvoyé", async () => {
    const { id } = dataOf(await runAction(quote.createDraft, A.ctx, draft({ lines: [line({ productId: productA, description: "Vis 4x40" })] })));
    const d = dataOf(await runAction(quote.get, A.ctx, { id }));
    expect(d.lines[0].productId).toBe(productA);
    expect(JSON.stringify(d)).not.toMatch(/purchase|0\.80/);
  });

  it("client ou produit d'une autre entreprise → introuvable ; client ou produit archivé → refusé", async () => {
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ customerId: customerB })))).toBe("NOT_FOUND");
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ lines: [line({ productId: productB })] })))).toBe("NOT_FOUND");
    const archivedCustomer = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Ancien client" })).id;
    await runAction(archiveCustomerSpec, A.ctx, { id: archivedCustomer });
    expect(field(await runAction(inv.createDraft, A.ctx, draft({ customerId: archivedCustomer })), "customerId")).toBe("errors.customer_archived");
    const archivedProduct = dataOf(await runAction(createProductSpec, A.ctx, { kind: "SERVICE", reference: "OLD-1", name: "Ancien", unit: "HOUR", vatCode: "VAT_20", salePriceHt: "10" })).id;
    await runAction(archiveProductSpec, A.ctx, { id: archivedProduct });
    expect(field(await runAction(inv.createDraft, A.ctx, draft({ lines: [line({ productId: archivedProduct })] })), "lines")).toBe("errors.product_archived");
  });

  it("code TVA hors référentiel à la date du document → refusé", async () => {
    const r = await runAction(inv.createDraft, A.ctx, draft({ lines: [line({ vatCode: "VAT_14" })] }));
    expect(code(r)).toBe("VALIDATION");
    expect(field(r, "lines")).toBe("errors.vat_code_invalid");
  });

  it("quantité nulle ou négative, remise > 100 %, 201 lignes, unité inconnue → refusés", async () => {
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ lines: [line({ quantity: "0" })] })))).toBe("VALIDATION");
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ lines: [line({ quantity: "-1" })] })))).toBe("VALIDATION");
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ lines: [line({ discountPercent: "101" })] })))).toBe("VALIDATION");
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ lines: [line({ unit: "BARIL" })] })))).toBe("VALIDATION");
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ lines: Array.from({ length: 201 }, () => line()) })))).toBe("VALIDATION");
    expect(code(await runAction(inv.createDraft, A.ctx, draft({ lines: Array.from({ length: 200 }, () => line({ quantity: "1,5" })) })))).toBe("OK");
  });

  it("un brouillon se modifie (lignes remplacées, totaux recalculés) et se supprime", async () => {
    const { id } = dataOf(await runAction(inv.createDraft, A.ctx, draft()));
    expect(code(await runAction(inv.updateDraft, A.ctx, { id, ...draft({ notes: "Livré au dépôt", lines: [line({ quantity: "3" })] }) }))).toBe("OK");
    expect(dataOf(await runAction(inv.get, A.ctx, { id }))).toMatchObject({ notes: "Livré au dépôt", totalTtc: "360.00" });
    expect(code(await runAction(inv.deleteDraft, A.ctx, { id }))).toBe("OK");
    expect(code(await runAction(inv.get, A.ctx, { id }))).toBe("NOT_FOUND");
  });

  it("un document validé ne se modifie ni ne se supprime : message clair, pas d'erreur SQL", async () => {
    const { id } = dataOf(await runAction(inv.createDraft, A.ctx, draft()));
    await platformDb.salesDocument.update({ where: { id }, data: { status: "VALIDATED", number: `FA-TEST-${id.slice(0, 6)}` } });
    const u = await runAction(inv.updateDraft, A.ctx, { id, ...draft() });
    expect(code(u)).toBe("CONFLICT");
    expect((u as { error: { messageKey: string } }).error.messageKey).toBe("errors.document_not_draft");
    expect(code(await runAction(inv.deleteDraft, A.ctx, { id }))).toBe("CONFLICT");
  });

  it("un document d'un type ne s'ouvre pas avec les actions d'un autre type", async () => {
    const { id } = dataOf(await runAction(quote.createDraft, A.ctx, draft()));
    expect(code(await runAction(inv.get, A.ctx, { id }))).toBe("NOT_FOUND");
    expect(code(await runAction(inv.deleteDraft, A.ctx, { id }))).toBe("NOT_FOUND");
  });

  it("droits : le commercial crée des devis et des brouillons de facture, pas d'avoir ; l'utilisateur simple ne voit rien", async () => {
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(quote.createDraft, rep.ctx, draft()))).toBe("OK");
    expect(code(await runAction(inv.createDraft, rep.ctx, draft()))).toBe("OK");
    expect(code(await runAction(salesSpecs.CREDIT_NOTE.createDraft, rep.ctx, draft()))).toBe("FORBIDDEN");
    const basic = await memberContext(A.tenantId, "basic_user");
    expect(code(await runAction(inv.list, basic.ctx, {}))).toBe("FORBIDDEN");
  });

  it("liste : filtrée par type, recherche par client, isolée par entreprise", async () => {
    const other = dataOf(await runAction(createCustomerSpec, A.ctx, { kind: "INDIVIDUAL", name: "Société Zéphyr" })).id;
    await runAction(quote.createDraft, A.ctx, draft({ customerId: other }));
    const res = dataOf(await runAction(quote.list, A.ctx, { q: "zéphyr" }));
    expect(res.rows.length).toBe(1);
    expect(res.rows[0]).toMatchObject({ customerName: "Société Zéphyr", status: "DRAFT", number: null });
    expect(dataOf(await runAction(quote.list, B.ctx, {})).rows).toEqual([]);
    expect(dataOf(await runAction(inv.list, A.ctx, {})).rows.every((r) => r.type === "INVOICE")).toBe(true);
  });
});
