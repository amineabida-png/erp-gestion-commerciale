import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { createCustomerSpec, decideCustomerTermSpec, getCustomerSpec, updateCustomerSpec } from "@/modules/crm/customers/specs";
import { createSupplierSpec, decideSupplierTermSpec, getSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { attachmentSpecs } from "@/modules/attachments/specs";
import { effectiveTermDays } from "@/modules/payment-terms/terms";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { memberContext } from "../helpers/context";
import { dataOf, msg, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
const TODAY = casablancaToday().toISOString().slice(0, 10);
const pdf = (name = "convention.pdf") => new File([new TextEncoder().encode("%PDF-1.4\n% spécimen\n%%EOF")], name, { type: "application/pdf" });
const base = { kind: "INDIVIDUAL", name: "Client Spécimen", billingAddress: "1 rue Test", billingCity: "Rabat" };
const fe = (r: { ok: boolean }) => (r as unknown as { error: { fieldErrors?: Record<string, string[]> } }).error.fieldErrors;

beforeAll(async () => {
  A = await salesCompany();
});

describe("délai de paiement (loi 69-21, choix du propriétaire)", () => {
  it("jusqu'à 60 jours : libre ; au-delà de 120 : refusé ; 61 à 120 : convention obligatoire", async () => {
    const ok = dataOf(await runAction(createCustomerSpec, A.ctx, { ...base, paymentTermDays: "60" }));
    expect((dataOf(await runAction(getCustomerSpec, A.ctx, { id: ok.id }))).term).toMatchObject({ days: 60, effectiveDays: 60, mode: "LEGAL" });
    const over = await runAction(createCustomerSpec, A.ctx, { ...base, paymentTermDays: "121" });
    expect(fe(over)?.paymentTermDays).toEqual(["errors.payment_term_max"]);
    const none = await runAction(createCustomerSpec, A.ctx, { ...base, paymentTermDays: "90" });
    expect(fe(none)?.paymentTermMode).toEqual(["errors.payment_term_convention_required"]);
    const noCheck = await runAction(createCustomerSpec, A.ctx, { ...base, paymentTermDays: "90", paymentTermMode: "DECLARED" });
    expect(fe(noCheck)?.acceptResponsibility).toEqual(["errors.payment_term_responsibility_required"]);
    const noFile = await runAction(createCustomerSpec, A.ctx, { ...base, paymentTermDays: "90", paymentTermMode: "DOCUMENT" });
    expect(fe(noFile)?.conventionFile).toEqual(["errors.payment_term_document_required"]);
  });

  it("convention déclarée : appliquée tout de suite, déclarant et date conservés", async () => {
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, { ...base, paymentTermDays: "90", paymentTermMode: "DECLARED", acceptResponsibility: "on" }));
    const term = dataOf(await runAction(getCustomerSpec, A.ctx, { id: c.id })).term;
    expect(term).toMatchObject({ days: 90, effectiveDays: 90, mode: "DECLARED", status: "VALIDATED" });
    expect(term.declaredBy).toBeTruthy();
    expect(term.declaredAt).toBeInstanceOf(Date);
    const audit = await platformDb.auditLog.findFirst({ where: { tenantId: A.tenantId, entityId: c.id, action: "customer.create" } });
    expect(audit).not.toBeNull();
  });

  it("convention scannée : 60 jours tant qu'elle n'est pas validée, puis 120 ; refusée : 60", async () => {
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, { ...base, paymentTermDays: "120", paymentTermMode: "DOCUMENT", conventionFile: pdf() }));
    let term = dataOf(await runAction(getCustomerSpec, A.ctx, { id: c.id })).term;
    expect(term).toMatchObject({ days: 120, effectiveDays: 60, mode: "DOCUMENT", status: "PENDING" });
    const files = dataOf(await runAction(attachmentSpecs.customer.list, A.ctx, { entityId: c.id }));
    expect(files.map((f) => [f.fileName, f.mimeType])).toEqual([["convention.pdf", "application/pdf"]]);
    expect(term.attachmentId).toBe(files[0].id);

    // Facture validée pendant la vérification : échéance à 60 jours.
    const inv = async () => {
      const id = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, {
        customerId: c.id, date: TODAY, paymentMode: "VIREMENT",
        lines: [{ productId: A.product, quantity: "1", unitPriceHt: "100", description: "Article", unit: "UNIT", discountPercent: "0", vatCode: "VAT_20" }],
      })).id;
      dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id }));
      const d = await platformDb.salesDocument.findUniqueOrThrow({ where: { id } });
      return Math.round((d.dueDate!.getTime() - d.date.getTime()) / 86_400_000);
    };
    expect(await inv()).toBe(60);

    // Un commercial ne peut ni valider ni retirer la convention.
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect((await runAction(decideCustomerTermSpec, rep.ctx, { id: c.id, verdict: "VALIDATED" })).ok).toBe(false);
    expect(msg(await runAction(attachmentSpecs.customer.remove, A.ctx, { id: files[0].id }))).toBe("errors.attachment_in_use");

    const fin = await memberContext(A.tenantId, "finance_manager");
    dataOf(await runAction(decideCustomerTermSpec, fin.ctx, { id: c.id, verdict: "VALIDATED" }));
    term = dataOf(await runAction(getCustomerSpec, A.ctx, { id: c.id })).term;
    expect(term).toMatchObject({ effectiveDays: 120, status: "VALIDATED" });
    expect(term.decidedBy).toBeTruthy();
    expect(await inv()).toBe(120);
    expect(msg(await runAction(decideCustomerTermSpec, fin.ctx, { id: c.id, verdict: "REJECTED" }))).toBe("errors.payment_term_nothing_to_decide");

    // Nouveau nombre de jours : nouvelle convention exigée ; retour à 60 : la pièce redevient libre.
    const upd = { id: c.id, ...base, paymentTermDays: "90" };
    expect(fe(await runAction(updateCustomerSpec, A.ctx, upd))?.paymentTermMode).toEqual(["errors.payment_term_convention_required"]);
    dataOf(await runAction(updateCustomerSpec, A.ctx, { ...upd, paymentTermDays: "120" })); // même délai : convention conservée
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id: c.id })).term).toMatchObject({ mode: "DOCUMENT", status: "VALIDATED" });
    dataOf(await runAction(updateCustomerSpec, A.ctx, { ...upd, paymentTermDays: "30" }));
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id: c.id })).term).toMatchObject({ mode: "LEGAL", attachmentId: null });
    dataOf(await runAction(attachmentSpecs.customer.remove, A.ctx, { id: files[0].id }));
  });

  it("fournisseur : même règle ; convention refusée = 60 jours", async () => {
    const s = dataOf(await runAction(createSupplierSpec, A.ctx, { name: "Fournisseur Spécimen", paymentTermDays: "100", paymentTermMode: "DOCUMENT", conventionFile: pdf("accord.pdf") }));
    dataOf(await runAction(decideSupplierTermSpec, A.ctx, { id: s.id, verdict: "REJECTED" }));
    expect(dataOf(await runAction(getSupplierSpec, A.ctx, { id: s.id })).term).toMatchObject({ days: 100, effectiveDays: 60, status: "REJECTED" });
  });

  it("fiches existantes au-delà de 60 jours sans convention : 60 jours appliqués", () => {
    expect(effectiveTermDays({ paymentTermDays: 200, paymentTermMode: "LEGAL", paymentTermStatus: null })).toBe(60);
    expect(effectiveTermDays({ paymentTermDays: 45, paymentTermMode: "LEGAL", paymentTermStatus: null })).toBe(45);
  });
});

describe("pièces jointes", () => {
  it("PDF, PNG ou JPEG reconnus par leur contenu, 5 Mo au plus, droits de l'objet", async () => {
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, base)).id;
    const fake = new File([new TextEncoder().encode("MZ exécutable")], "facture.pdf", { type: "application/pdf" });
    expect(fe(await runAction(attachmentSpecs.customer.upload, A.ctx, { entityId: c, file: fake }))?.file).toEqual(["errors.attachment_type"]);
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1).fill(0x25)], "gros.pdf");
    expect(fe(await runAction(attachmentSpecs.customer.upload, A.ctx, { entityId: c, file: big }))?.file).toEqual(["errors.attachment_too_large"]);
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], "../../photo du chantier.exe", { type: "image/png" });
    const id = dataOf(await runAction(attachmentSpecs.customer.upload, A.ctx, { entityId: c, file: png })).id;
    const got = dataOf(await runAction(attachmentSpecs.customer.content, A.ctx, { id }));
    expect([got.fileName, got.mimeType, got.content.length]).toEqual(["photo du chantier.png", "image/png", 11]);
    // Ni à travers un autre type d'objet, ni depuis une autre entreprise.
    expect((await runAction(attachmentSpecs.supplier.content, A.ctx, { id })).ok).toBe(false);
    const B = await salesCompany();
    expect((await runAction(attachmentSpecs.customer.content, B.ctx, { id })).ok).toBe(false);
    // Lecture seule : un comptable voit, mais ne joint pas.
    const acc = await memberContext(A.tenantId, "accountant");
    expect(dataOf(await runAction(attachmentSpecs.customer.list, acc.ctx, { entityId: c }))).toHaveLength(1);
    expect((await runAction(attachmentSpecs.customer.upload, acc.ctx, { entityId: c, file: png })).ok).toBe(false);
  });
});

describe("fiches existantes au-delà de 60 jours (avant la vague D)", () => {
  it("restent archivables et modifiables hors délai ; le délai ne se ressaisit pas sans convention", async () => {
    const { Client } = await import("pg");
    const { loadTestEnv } = await import("../setup/test-env");
    const { archiveCustomerSpec } = await import("@/modules/crm/customers/specs");
    const { setSupplierActiveSpec } = await import("@/modules/purchases/suppliers/specs");
    const c = dataOf(await runAction(createCustomerSpec, A.ctx, { ...base, name: "Client ancien", paymentTermDays: "30" })).id;
    const s = dataOf(await runAction(createSupplierSpec, A.ctx, { name: "Fournisseur ancien", paymentTermDays: "30" })).id;
    // Simule une fiche saisie avant la loi appliquée par l'application : 90 jours sans convention.
    const owner = new Client({ connectionString: loadTestEnv().DATABASE_URL_OWNER });
    await owner.connect();
    try {
      await owner.query("BEGIN");
      await owner.query("SELECT set_config('app.tenant_id', $1, true)", [A.tenantId]);
      await owner.query("ALTER TABLE customer DISABLE TRIGGER customer_payment_term_69_21");
      await owner.query("ALTER TABLE supplier DISABLE TRIGGER supplier_payment_term_69_21");
      await owner.query("UPDATE customer SET payment_term_days = 90 WHERE id = $1", [c]);
      await owner.query("UPDATE supplier SET payment_term_days = 90 WHERE id = $1", [s]);
      await owner.query("ALTER TABLE customer ENABLE TRIGGER customer_payment_term_69_21");
      await owner.query("ALTER TABLE supplier ENABLE TRIGGER supplier_payment_term_69_21");
      await owner.query("COMMIT");
    } finally {
      await owner.end();
    }
    expect(dataOf(await runAction(getCustomerSpec, A.ctx, { id: c })).term).toMatchObject({ days: 90, effectiveDays: 60, mode: "LEGAL" });
    dataOf(await runAction(archiveCustomerSpec, A.ctx, { id: c }));
    dataOf(await runAction(setSupplierActiveSpec, A.ctx, { id: s, active: false }));
    // La base elle-même refuse de saisir plus de 60 jours sans convention, ou plus de 120 jours.
    const db = new Client({ connectionString: loadTestEnv().DATABASE_URL_OWNER });
    await db.connect();
    try {
      await db.query("SELECT set_config('app.tenant_id', $1, false)", [A.tenantId]);
      await expect(db.query("UPDATE customer SET payment_term_days = 90 WHERE id = $1", [c])).rejects.toThrow(/69-21/);
      await expect(db.query("UPDATE supplier SET payment_term_days = 130, payment_term_mode = 'DECLARED' WHERE id = $1", [s])).rejects.toThrow(/69-21/);
      await expect(db.query("UPDATE customer SET payment_term_days = 45 WHERE id = $1", [c])).resolves.toMatchObject({ rowCount: 1 });
    } finally {
      await db.end();
    }
    // Ressaisir 90 jours exige une convention.
    const again = await runAction(updateCustomerSpec, A.ctx, { id: c, ...base, name: "Client ancien", paymentTermDays: "90" });
    expect(fe(again)?.paymentTermMode).toEqual(["errors.payment_term_convention_required"]);
  });
});
