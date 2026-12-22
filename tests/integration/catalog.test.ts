import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { archiveCategorySpec, createCategorySpec, listCategoriesSpec, updateCategorySpec } from "@/modules/catalog/categories/specs";
import {
  archiveProductSpec, createProductSpec, getProductSpec, listProductsSpec, listVatOptionsSpec,
  restoreProductSpec, updateProductSpec,
} from "@/modules/catalog/products/specs";
import { platformDb } from "@/platform/admin/db";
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

beforeAll(async () => {
  await ensureFiscalVatRules();
  A = await adminContext();
  B = await adminContext();
});

const product = (over: Record<string, unknown> = {}) => ({
  kind: "STOCK", reference: "vis-4x40", name: "Vis 4x40", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "1,50", purchasePriceHt: "0,80", ...over,
});

describe("catégories", () => {
  it("création, code en double → CONFLICT, même code dans B → OK, modification et archivage", async () => {
    const { id } = dataOf(await runAction(createCategorySpec, A.ctx, { code: "quinc", name: "Quincaillerie" }));
    expect((await platformDb.productCategory.findUniqueOrThrow({ where: { id } })).code).toBe("QUINC");
    const dup = await runAction(createCategorySpec, A.ctx, { code: "QUINC", name: "Doublon" });
    expect(code(dup)).toBe("CONFLICT");
    expect(field(dup, "code")).toBe("errors.code_taken");
    expect(code(await runAction(createCategorySpec, B.ctx, { code: "QUINC", name: "Quincaillerie B" }))).toBe("OK");
    expect(code(await runAction(updateCategorySpec, A.ctx, { id, name: "Quincaillerie générale" }))).toBe("OK");
    const list = dataOf(await runAction(listCategoriesSpec, A.ctx, {}));
    expect(list.map((c) => c.name)).toEqual(["Quincaillerie générale"]);
    const bCat = await platformDb.productCategory.findFirstOrThrow({ where: { tenantId: B.tenantId, code: "QUINC" } });
    expect(code(await runAction(updateCategorySpec, A.ctx, { id: bCat.id, name: "Piraté" }))).toBe("NOT_FOUND");
    expect(code(await runAction(archiveCategorySpec, A.ctx, { id: bCat.id }))).toBe("NOT_FOUND");
  });
});

describe("produits : création et validation", () => {
  it("produit stocké : prix « ١٢٠,٥ » → 120.50, référence en majuscules, TVA VAT_20, audit", async () => {
    const { id } = dataOf(await runAction(createProductSpec, A.ctx, product({ reference: "vis-120", salePriceHt: "١٢٠,٥" })));
    const row = await platformDb.product.findUniqueOrThrow({ where: { id } });
    expect([row.reference, row.salePriceHt.toFixed(2), row.purchasePriceHt?.toFixed(2), row.vatCode, row.unit]).toEqual(["VIS-120", "120.50", "0.80", "VAT_20", "UNIT"]);
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, action: "product.create", entityId: id } })).toBe(1);
  });

  it("service sans prix d'achat accepté ; unité inconnue → VALIDATION", async () => {
    expect(code(await runAction(createProductSpec, A.ctx, { kind: "SERVICE", reference: "POSE", name: "Pose", unit: "HOUR", vatCode: "VAT_20", salePriceHt: "150" }))).toBe("OK");
    const bad = await runAction(createProductSpec, A.ctx, { kind: "SERVICE", reference: "POSE-2", name: "Pose 2", unit: "BARIL", vatCode: "VAT_20", salePriceHt: "150" });
    expect(code(bad)).toBe("VALIDATION");
    expect(field(bad, "unit")).toBeDefined();
  });

  it("code TVA inconnu ou retiré → VALIDATION sur vatCode ; options = taux en vigueur", async () => {
    const unknown = await runAction(createProductSpec, A.ctx, product({ reference: "TVA-X", vatCode: "VAT_99" }));
    expect(code(unknown)).toBe("VALIDATION");
    expect(field(unknown, "vatCode")).toBe("errors.vat_code_invalid");
    const rule = await platformDb.taxRule.findFirstOrThrow({ where: { code: "VAT_10" }, orderBy: { effectiveFrom: "desc" } });
    await platformDb.taxRule.update({ where: { id: rule.id }, data: { status: "RETIRED" } });
    try {
      expect(dataOf(await runAction(listVatOptionsSpec, A.ctx, {})).map((o) => o.code)).not.toContain("VAT_10");
      expect(field(await runAction(createProductSpec, A.ctx, product({ reference: "TVA-10", vatCode: "VAT_10" })), "vatCode")).toBe("errors.vat_code_invalid");
    } finally {
      await platformDb.taxRule.update({ where: { id: rule.id }, data: { status: rule.status } });
    }
    expect(dataOf(await runAction(listVatOptionsSpec, A.ctx, {})).map((o) => o.code)).toEqual(expect.arrayContaining(["VAT_20", "VAT_10", "VAT_EXEMPT"]));
  });

  it("référence ou code-barres en double → CONFLICT sur le champ ; autre entreprise → OK", async () => {
    dataOf(await runAction(createProductSpec, A.ctx, product({ reference: "DUP-1", barcode: "6111234567890" })));
    const dupRef = await runAction(createProductSpec, A.ctx, product({ reference: "dup-1", barcode: "" }));
    expect([code(dupRef), field(dupRef, "reference")]).toEqual(["CONFLICT", "errors.reference_taken"]);
    const dupBar = await runAction(createProductSpec, A.ctx, product({ reference: "DUP-2", barcode: "6111234567890" }));
    expect([code(dupBar), field(dupBar, "barcode")]).toEqual(["CONFLICT", "errors.barcode_taken"]);
    expect(code(await runAction(createProductSpec, B.ctx, product({ reference: "DUP-1", barcode: "6111234567890" })))).toBe("OK");
  });

  it("référence au mauvais format → VALIDATION reference_format", async () => {
    expect(field(await runAction(createProductSpec, A.ctx, product({ reference: "vis 4x40 !" })), "reference")).toBe("errors.reference_format");
  });

  it("catégorie de l'entreprise B ou archivée → NOT_FOUND", async () => {
    const bCat = dataOf(await runAction(createCategorySpec, B.ctx, { code: "BCAT", name: "Catégorie B" }));
    expect(code(await runAction(createProductSpec, A.ctx, product({ reference: "CAT-B", categoryId: bCat.id })))).toBe("NOT_FOUND");
    const old = dataOf(await runAction(createCategorySpec, A.ctx, { code: "OLD", name: "Ancienne" }));
    await runAction(archiveCategorySpec, A.ctx, { id: old.id });
    expect(code(await runAction(createProductSpec, A.ctx, product({ reference: "CAT-OLD", categoryId: old.id })))).toBe("NOT_FOUND");
  });
});

describe("produits : coût protégé, liste, droits", () => {
  it("le commercial ne voit pas purchasePriceHt ; le responsable des stocks le voit", async () => {
    const { id } = dataOf(await runAction(createProductSpec, A.ctx, product({ reference: "COUT-1" })));
    const rep = await memberContext(A.tenantId, "sales_rep");
    const repRow = dataOf(await runAction(listProductsSpec, rep.ctx, { q: "COUT-1" })).rows[0];
    expect("purchasePriceHt" in repRow).toBe(false);
    expect("purchasePriceHt" in dataOf(await runAction(getProductSpec, rep.ctx, { id }))).toBe(false);
    const stock = await memberContext(A.tenantId, "stock_manager");
    expect(dataOf(await runAction(getProductSpec, stock.ctx, { id })).purchasePriceHt).toBe("0.80");
  });

  it("un rôle sans accès au coût ne peut ni écrire ni effacer le prix d'achat", async () => {
    const { id } = dataOf(await runAction(createProductSpec, A.ctx, product({ reference: "COUT-2" })));
    const manager = await memberContext(A.tenantId, "manager");
    const base = { id, kind: "STOCK", reference: "COUT-2", name: "Vis modifiée", unit: "UNIT", vatCode: "VAT_20", salePriceHt: "2" };
    expect(code(await runAction(updateProductSpec, manager.ctx, { ...base, purchasePriceHt: "0,10" }))).toBe("FORBIDDEN");
    expect(code(await runAction(updateProductSpec, manager.ctx, base))).toBe("OK");
    const row = await platformDb.product.findUniqueOrThrow({ where: { id } });
    expect([row.name, row.salePriceHt.toFixed(2), row.purchasePriceHt?.toFixed(2)]).toEqual(["Vis modifiée", "2.00", "0.80"]);
  });

  it("liste : recherche par référence, filtres catégorie et type, pagination par 30, archivage et restauration", async () => {
    const C = await adminContext();
    const cat = dataOf(await runAction(createCategorySpec, C.ctx, { code: "ELEC", name: "Électricité" }));
    for (let i = 0; i < 30; i++) await runAction(createProductSpec, C.ctx, product({ reference: `CAB-${i}`, name: `Câble ${i}`, categoryId: cat.id }));
    const svc = dataOf(await runAction(createProductSpec, C.ctx, { kind: "SERVICE", reference: "INSTALL", name: "Installation", unit: "HOUR", vatCode: "VAT_20", salePriceHt: "200" }));
    const all = dataOf(await runAction(listProductsSpec, C.ctx, {}));
    expect([all.rows.length, all.total, all.pageSize]).toEqual([30, 31, 30]);
    expect(dataOf(await runAction(listProductsSpec, C.ctx, { page: "2" })).rows.length).toBe(1);
    expect(dataOf(await runAction(listProductsSpec, C.ctx, { categoryId: cat.id })).total).toBe(30);
    expect(dataOf(await runAction(listProductsSpec, C.ctx, { kind: "SERVICE" })).rows.map((r) => r.reference)).toEqual(["INSTALL"]);
    const found = dataOf(await runAction(listProductsSpec, C.ctx, { q: "cab-1" })).rows.map((r) => r.reference).sort();
    expect(found).toEqual(["CAB-1", "CAB-10", "CAB-11", "CAB-12", "CAB-13", "CAB-14", "CAB-15", "CAB-16", "CAB-17", "CAB-18", "CAB-19"]);
    expect(dataOf(await runAction(listProductsSpec, C.ctx, { q: "cab-1" })).rows.find((r) => r.reference === "CAB-1")?.categoryName).toBe("Électricité");
    await runAction(archiveProductSpec, C.ctx, { id: svc.id });
    expect(dataOf(await runAction(listProductsSpec, C.ctx, {})).total).toBe(30);
    expect(dataOf(await runAction(listProductsSpec, C.ctx, { status: "archived" })).rows.map((r) => r.id)).toEqual([svc.id]);
    expect(code(await runAction(restoreProductSpec, C.ctx, { id: svc.id }))).toBe("OK");
  });

  it("produit de B : lecture, modification, archivage → NOT_FOUND ; commercial ne crée pas", async () => {
    const bp = dataOf(await runAction(createProductSpec, B.ctx, product({ reference: "B-ONLY" })));
    expect(code(await runAction(getProductSpec, A.ctx, { id: bp.id }))).toBe("NOT_FOUND");
    expect(code(await runAction(updateProductSpec, A.ctx, { ...product({ reference: "B-ONLY" }), id: bp.id }))).toBe("NOT_FOUND");
    expect(code(await runAction(archiveProductSpec, A.ctx, { id: bp.id }))).toBe("NOT_FOUND");
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(createProductSpec, rep.ctx, product({ reference: "REP" })))).toBe("FORBIDDEN");
  });

  it("module catalog désactivé → MODULE_DISABLED", async () => {
    const C = await adminContext();
    await platformDb.tenantModule.update({ where: { tenantId_moduleKey: { tenantId: C.tenantId, moduleKey: "catalog" } }, data: { enabled: false } });
    expect(code(await runAction(listProductsSpec, C.ctx, {}))).toBe("MODULE_DISABLED");
    expect(code(await runAction(createCategorySpec, C.ctx, { code: "X1", name: "Refusée" }))).toBe("MODULE_DISABLED");
  });
});
