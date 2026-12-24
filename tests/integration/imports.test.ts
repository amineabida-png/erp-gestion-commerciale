import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { buildXlsx } from "@/lib/office/xlsx";
import { buildCsv } from "@/lib/office/csv";
import { createWarehouseSpec } from "@/modules/settings/warehouses/specs";
import { setStockWarehouseSpec } from "@/modules/inventory/specs";
import { importDataSpec, previewImportSpec } from "@/modules/imports/specs";
import { memberContext } from "../helpers/context";
import { code, dataOf, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
const csv = (rows: (string | number)[][], name = "import.csv") => new File([buildCsv(rows)], name, { type: "text/csv" });
const count = (model: "customer" | "product" | "supplier") => (platformDb[model] as unknown as { count: (a: object) => Promise<number> }).count({ where: { tenantId: A.tenantId } });

beforeAll(async () => {
  A = await salesCompany();
});

describe("import de données avec aperçu", () => {
  it("clients : en-têtes reconnus sans accents ni casse, aperçu sans rien enregistrer, puis import", async () => {
    const before = await count("customer");
    const file = csv([
      ["type", "RAISON SOCIALE", "ICE", "Ville", "Délai de paiement (jours)", "Colonne inconnue"],
      ["Société", "Atlas Spécimen SARL", "001523456000078", "Casablanca", "30", "x"],
      ["Particulier", "Ahmed Spécimen", "", "Rabat", "0", ""],
    ]);
    const p = dataOf(await runAction(previewImportSpec, A.ctx, { type: "customers", file }));
    expect(p).toMatchObject({ total: 2, valid: 2, issues: [], unknownHeaders: ["Colonne inconnue"], imported: 0 });
    expect(await count("customer")).toBe(before);
    const r = dataOf(await runAction(importDataSpec, A.ctx, { type: "customers", file }));
    expect(r.imported).toBe(2);
    expect(await count("customer")).toBe(before + 2);
    const c = await platformDb.customer.findFirstOrThrow({ where: { tenantId: A.tenantId, name: "Atlas Spécimen SARL" } });
    expect([c.kind, c.ice, c.paymentTermDays, c.billingCity]).toEqual(["COMPANY", "001523456000078", 30, "Casablanca"]);
    expect(await platformDb.auditLog.count({ where: { tenantId: A.tenantId, action: "data.import" } })).toBe(1);
  });

  it("une seule ligne en erreur : rapport ligne par ligne et rien n'est enregistré", async () => {
    const before = await count("customer");
    const file = csv([
      ["Type", "Raison sociale", "ICE", "Délai de paiement (jours)"],
      ["Société", "Sans ICE SARL", "", "30"],
      ["Particulier", "Client Correct", "", "30"],
      ["Particulier", "Délai Illégal", "", "90"],
      ["Société", "Doublon ICE", "001523456000078", "0"],
    ]);
    const r = dataOf(await runAction(importDataSpec, A.ctx, { type: "customers", file }));
    expect(r.imported).toBe(0);
    expect(r.valid).toBe(1);
    expect(r.issues.map((x) => [x.row, x.field])).toEqual([[2, "ice"], [4, "paymentTermMode"], [5, expect.anything()]]);
    expect(r.issues[1].messageKey).toBe("errors.payment_term_convention_required");
    expect(await count("customer")).toBe(before);
  });

  it("produits depuis Excel : famille inconnue signalée ; TVA en pourcentage et unité en clair acceptées", async () => {
    const xlsx = (rows: (string | number)[][]) => new File([buildXlsx([{ name: "Produits", rows }]) as Uint8Array<ArrayBuffer>], "produits.xlsx");
    const head = ["Type", "Référence", "Désignation", "Unité", "TVA (%)", "Prix de vente HT", "Famille"];
    const bad = dataOf(await runAction(previewImportSpec, A.ctx, { type: "products", file: xlsx([head, ["Stocké", "FER-8", "Fer à béton 8 mm", "kg", "20", 12.5, "Inconnue"]]) }));
    expect(bad.issues).toEqual([{ row: 2, field: "category", messageKey: "errors.import_category_unknown" }]);
    const ok = dataOf(await runAction(importDataSpec, A.ctx, { type: "products", file: xlsx([head.slice(0, 6), ["Stocké", "FER-8", "Fer à béton 8 mm", "kg", "20", 12.5], ["Service", "POSE", "Pose", "heure", "20 %", "150"]]) }));
    expect(ok.imported).toBe(2);
    const fer = await platformDb.product.findFirstOrThrow({ where: { tenantId: A.tenantId, reference: "FER-8" } });
    expect([fer.unit, fer.vatCode, fer.salePriceHt.toFixed(2)]).toEqual(["KG", "VAT_20", "12.50"]);
  });

  it("stock d'ouverture : produit par sa référence, coût moyen ; produit inconnu signalé", async () => {
    const wh = dataOf(await runAction(createWarehouseSpec, A.ctx, { code: "DEP1", name: "Dépôt" })).id;
    dataOf(await runAction(setStockWarehouseSpec, A.ctx, { warehouseId: wh }));
    const head = ["Référence produit", "Quantité", "Coût unitaire HT"];
    const bad = dataOf(await runAction(importDataSpec, A.ctx, { type: "stock", file: csv([head, ["CIM-35", "10", "50"], ["NEXISTE-PAS", "1", "1"]]) }));
    expect([bad.imported, bad.issues]).toEqual([0, [{ row: 3, field: "product", messageKey: "errors.import_product_unknown" }]]);
    const ok = dataOf(await runAction(importDataSpec, A.ctx, { type: "stock", file: csv([head, ["cim-35", "10", "50,00"]]) }));
    expect(ok.imported).toBe(1);
    const lvl = await platformDb.stockLevel.findFirstOrThrow({ where: { tenantId: A.tenantId, productId: A.product } });
    expect([lvl.quantity.toFixed(3), lvl.value.toFixed(2)]).toEqual(["10.000", "500.00"]);
  });

  it("fichier illisible, vide, colonne obligatoire absente ; droits", async () => {
    const bin = new File([new Uint8Array([0xff, 0xfe, 0x00, 0x41])], "x.csv");
    const r1 = await runAction(previewImportSpec, A.ctx, { type: "customers", file: bin });
    expect(r1.ok ? null : r1.error.messageKey).toBe("errors.import_unreadable");
    const r2 = await runAction(previewImportSpec, A.ctx, { type: "customers", file: csv([["Type", "Nom"]]) });
    expect(r2.ok ? null : r2.error.messageKey).toBe("errors.import_empty");
    const r3 = await runAction(previewImportSpec, A.ctx, { type: "customers", file: csv([["Nom"], ["X"]]) });
    expect(r3.ok ? null : [r3.error.messageKey, r3.error.fieldErrors?.columns]).toEqual(["errors.import_missing_columns", ["Type (Société ou Particulier)"]]);
    // Le responsable des stocks importe du stock, mais pas de clients (pas le droit de créer un client).
    const stock = await memberContext(A.tenantId, "stock_manager");
    expect(code(await runAction(previewImportSpec, stock.ctx, { type: "customers", file: csv([["Type", "Nom"], ["Particulier", "X"]]) }))).toBe("FORBIDDEN");
    const rep = await memberContext(A.tenantId, "sales_rep");
    expect(code(await runAction(previewImportSpec, rep.ctx, { type: "customers", file: csv([["Type", "Nom"], ["Particulier", "X"]]) }))).toBe("FORBIDDEN");
  });
});
