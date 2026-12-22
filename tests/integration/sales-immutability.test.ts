import { beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "@/platform/db/tenant";
import { platformDb } from "@/platform/admin/db";
import { createTenantFixture } from "../helpers/fixtures";

// Immutability of validated sales documents is enforced by the DATABASE (CGI art. 145: continuous series,
// 10-year retention): even a bug in the application cannot change or delete a validated document.
let A: Awaited<ReturnType<typeof createTenantFixture>>;
let B: Awaited<ReturnType<typeof createTenantFixture>>;
let customerA: string, customerB: string;
const asA = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant({ tenantId: A.tenant.id, userId: null }, fn);

async function doc(tenantId: string, customerId: string, type: "QUOTE" | "SALES_ORDER" | "INVOICE" | "CREDIT_NOTE", status: "DRAFT" | "VALIDATED", number: string | null = null) {
  const d = await platformDb.salesDocument.create({
    data: { tenantId, customerId, type, status: "DRAFT", date: new Date("2026-12-22"), totalHt: "100.00", totalVat: "20.00", totalTtc: "120.00" },
  });
  await platformDb.salesDocumentLine.create({
    data: { tenantId, documentId: d.id, position: 1, description: "Article", unit: "piece", quantity: "1", unitPriceHt: "100.00", vatCode: "VAT_20", vatRate: "20", lineHt: "100.00" },
  });
  // Lines are added while the document is a draft, then it is validated (the order the application follows).
  if (status === "VALIDATED") await platformDb.salesDocument.update({ where: { id: d.id }, data: { status, number, validatedAt: new Date() } });
  return d.id;
}

beforeAll(async () => {
  A = await createTenantFixture("salesA");
  B = await createTenantFixture("salesB");
  customerA = (await platformDb.customer.create({ data: { tenantId: A.tenant.id, code: "CLI-000001", kind: "INDIVIDUAL", name: "Client A" } })).id;
  customerB = (await platformDb.customer.create({ data: { tenantId: B.tenant.id, code: "CLI-000001", kind: "INDIVIDUAL", name: "Client B" } })).id;
});

describe("documents de vente : immuabilité garantie par la base", () => {
  it("un brouillon se modifie et se supprime", async () => {
    const id = await doc(A.tenant.id, customerA, "INVOICE", "DRAFT");
    await asA((tx) => tx.salesDocument.update({ where: { id }, data: { notes: "ok" } }));
    await asA((tx) => tx.salesDocumentLine.updateMany({ where: { documentId: id }, data: { description: "Modifié" } }));
    await asA(async (tx) => { await tx.salesDocumentLine.deleteMany({ where: { documentId: id } }); await tx.salesDocument.delete({ where: { id } }); });
    expect(await platformDb.salesDocument.findUnique({ where: { id } })).toBeNull();
  });

  it("un document validé ne se modifie pas et ne se supprime pas", async () => {
    const id = await doc(A.tenant.id, customerA, "INVOICE", "VALIDATED", "FA-T-0001");
    await expect(asA((tx) => tx.salesDocument.update({ where: { id }, data: { notes: "x" } }))).rejects.toThrow(/document de vente validé/);
    await expect(asA((tx) => tx.salesDocument.delete({ where: { id } }))).rejects.toThrow(/document de vente validé/);
  });

  it("les lignes d'un document validé ne se modifient, ne s'ajoutent ni ne se suppriment", async () => {
    const id = await doc(A.tenant.id, customerA, "INVOICE", "VALIDATED", "FA-T-0002");
    await expect(asA((tx) => tx.salesDocumentLine.updateMany({ where: { documentId: id }, data: { quantity: "5" } }))).rejects.toThrow(/document de vente validé/);
    await expect(asA((tx) => tx.salesDocumentLine.deleteMany({ where: { documentId: id } }))).rejects.toThrow(/document de vente validé/);
    await expect(asA((tx) => tx.salesDocumentLine.create({
      data: { tenantId: A.tenant.id, documentId: id, position: 2, description: "Ajout", unit: "piece", quantity: "1", unitPriceHt: "1.00", vatCode: "VAT_20", vatRate: "20", lineHt: "1.00" },
    }))).rejects.toThrow(/document de vente validé/);
    await expect(asA((tx) => tx.salesDocumentVatTotal.create({
      data: { tenantId: A.tenant.id, documentId: id, vatCode: "VAT_20", vatRate: "20", baseHt: "1.00", vatAmount: "0.20" },
    }))).rejects.toThrow(/document de vente validé/);
  });

  it("devis et commande validés peuvent être annulés ; facture et avoir jamais", async () => {
    for (const type of ["QUOTE", "SALES_ORDER"] as const) {
      const id = await doc(A.tenant.id, customerA, type, "VALIDATED", `${type}-T-1`);
      await asA((tx) => tx.salesDocument.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() } }));
    }
    for (const type of ["INVOICE", "CREDIT_NOTE"] as const) {
      const id = await doc(A.tenant.id, customerA, type, "VALIDATED", `${type}-T-2`);
      await expect(asA((tx) => tx.salesDocument.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() } }))).rejects.toThrow(/document de vente validé/);
    }
  });

  it("un document annulé ne revient pas en arrière", async () => {
    const id = await doc(A.tenant.id, customerA, "QUOTE", "VALIDATED", "QUOTE-T-3");
    await asA((tx) => tx.salesDocument.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() } }));
    await expect(asA((tx) => tx.salesDocument.update({ where: { id }, data: { status: "VALIDATED" } }))).rejects.toThrow(/document de vente validé/);
  });

  it("deux documents du même type ne partagent pas un numéro dans une entreprise ; une autre entreprise peut l'avoir", async () => {
    await doc(A.tenant.id, customerA, "INVOICE", "VALIDATED", "FA-DUP-1");
    await expect(doc(A.tenant.id, customerA, "INVOICE", "VALIDATED", "FA-DUP-1")).rejects.toThrow(/Unique constraint|unique/i);
    await doc(B.tenant.id, customerB, "INVOICE", "VALIDATED", "FA-DUP-1");
  });

  it("l'entreprise A ne voit pas les documents ni les lignes de B", async () => {
    await doc(B.tenant.id, customerB, "QUOTE", "DRAFT");
    const seen = await asA(async (tx) => ({
      d: await tx.salesDocument.findMany({ select: { tenantId: true } }),
      l: await tx.salesDocumentLine.findMany({ select: { tenantId: true } }),
    }));
    expect(new Set([...seen.d, ...seen.l].map((r) => r.tenantId))).toEqual(new Set([A.tenant.id]));
  });
});
