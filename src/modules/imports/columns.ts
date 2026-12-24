import type { Permission } from "@/platform/permissions/catalog";
import type { ModuleKey } from "@/platform/tenancy/modules";

// Import templates (wave D): each column has its field, its French header (the template) and accepted aliases.
// Headers are compared without case, accents, spaces or punctuation, so "Délai de paiement (jours)" = "delaidepaiementjours".

export const IMPORT_TYPES = ["customers", "suppliers", "products", "stock"] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];
export type Column = { field: string; header: string; aliases: string[]; required?: boolean };

export const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, "");

export const IMPORT_TARGETS: Record<ImportType, { permission: Permission; module: ModuleKey; columns: Column[] }> = {
  customers: {
    permission: "crm.customers.create", module: "crm",
    columns: [
      { field: "code", header: "Code", aliases: ["codeclient", "الرمز"] },
      { field: "kind", header: "Type (Société ou Particulier)", aliases: ["type", "typedeclient", "kind", "النوع"], required: true },
      { field: "name", header: "Raison sociale ou nom", aliases: ["raisonsociale", "nom", "name", "الاسم"], required: true },
      { field: "tradeName", header: "Nom commercial", aliases: ["enseigne", "tradename"] },
      { field: "ice", header: "ICE", aliases: [] },
      { field: "ifNumber", header: "IF", aliases: ["identifiantfiscal", "ifnumber"] },
      { field: "rcNumber", header: "RC", aliases: ["registreducommerce", "rcnumber"] },
      { field: "rcCity", header: "Ville du tribunal (RC)", aliases: ["villedutribunal", "villerc", "rccity"] },
      { field: "phone", header: "Téléphone", aliases: ["tel", "phone", "الهاتف"] },
      { field: "email", header: "Email", aliases: ["mail", "courriel"] },
      { field: "billingAddress", header: "Adresse de facturation", aliases: ["adresse", "billingaddress", "العنوان"] },
      { field: "billingCity", header: "Ville de facturation", aliases: ["ville", "billingcity", "المدينة"] },
      { field: "paymentTermDays", header: "Délai de paiement (jours)", aliases: ["delai", "delaidepaiement", "paymenttermdays"] },
      { field: "creditLimitMad", header: "Plafond de crédit (MAD)", aliases: ["plafond", "plafonddecredit", "creditlimitmad"] },
      { field: "notes", header: "Notes", aliases: ["remarques"] },
    ],
  },
  suppliers: {
    permission: "purchases.suppliers.create", module: "purchases",
    columns: [
      { field: "name", header: "Raison sociale", aliases: ["nom", "name", "الاسم"], required: true },
      { field: "tradeName", header: "Nom commercial", aliases: ["enseigne", "tradename"] },
      { field: "ice", header: "ICE", aliases: [] },
      { field: "ifNumber", header: "IF", aliases: ["identifiantfiscal", "ifnumber"] },
      { field: "rcNumber", header: "RC", aliases: ["registreducommerce", "rcnumber"] },
      { field: "rcCity", header: "Ville du tribunal (RC)", aliases: ["villedutribunal", "villerc", "rccity"] },
      { field: "phone", header: "Téléphone", aliases: ["tel", "phone", "الهاتف"] },
      { field: "email", header: "Email", aliases: ["mail", "courriel"] },
      { field: "address", header: "Adresse", aliases: ["address", "العنوان"] },
      { field: "city", header: "Ville", aliases: ["city", "المدينة"] },
      { field: "contactName", header: "Contact", aliases: ["nomducontact", "contactname"] },
      { field: "bankName", header: "Banque", aliases: ["bankname"] },
      { field: "rib", header: "RIB", aliases: [] },
      { field: "paymentTermDays", header: "Délai de paiement (jours)", aliases: ["delai", "delaidepaiement", "paymenttermdays"] },
      { field: "notes", header: "Notes", aliases: ["remarques"] },
    ],
  },
  products: {
    permission: "catalog.products.create", module: "catalog",
    columns: [
      { field: "kind", header: "Type (Stocké ou Service)", aliases: ["type", "kind", "النوع"], required: true },
      { field: "reference", header: "Référence", aliases: ["ref", "code", "reference", "المرجع"], required: true },
      { field: "name", header: "Désignation", aliases: ["nom", "libelle", "name", "التسمية"], required: true },
      { field: "description", header: "Description", aliases: [] },
      { field: "barcode", header: "Code-barres", aliases: ["codebarre", "ean", "barcode"] },
      { field: "category", header: "Famille", aliases: ["categorie", "category", "الفئة"] },
      { field: "brand", header: "Marque", aliases: ["brand"] },
      { field: "unit", header: "Unité", aliases: ["unit", "الوحدة"], required: true },
      { field: "vatCode", header: "TVA (%)", aliases: ["tva", "tauxdetva", "codetva", "vat", "vatcode"], required: true },
      { field: "salePriceHt", header: "Prix de vente HT", aliases: ["prixdevente", "prixvente", "prixht", "salepriceht"], required: true },
      { field: "purchasePriceHt", header: "Prix d'achat HT", aliases: ["prixdachat", "prixachat", "purchasepriceht"] },
      { field: "minStock", header: "Stock minimum", aliases: ["stockmin", "minstock"] },
    ],
  },
  stock: {
    permission: "inventory.stock.create", module: "inventory",
    columns: [
      { field: "product", header: "Référence produit", aliases: ["reference", "ref", "produit", "product", "المرجع"], required: true },
      { field: "quantity", header: "Quantité", aliases: ["qte", "quantite", "quantity", "الكمية"], required: true },
      { field: "unitCost", header: "Coût unitaire HT", aliases: ["cout", "coutunitaire", "prixunitaire", "unitcost"], required: true },
      { field: "warehouse", header: "Entrepôt (code)", aliases: ["entrepot", "depot", "warehouse"] },
      { field: "lotNumber", header: "Lot", aliases: ["numerodelot", "lotnumber"] },
      { field: "expiryDate", header: "Date de péremption", aliases: ["peremption", "expiry", "expirydate"] },
    ],
  },
};

const KIND: Record<string, string> = { societe: "COMPANY", entreprise: "COMPANY", company: "COMPANY", sarl: "COMPANY", sa: "COMPANY", شركة: "COMPANY", particulier: "INDIVIDUAL", individual: "INDIVIDUAL", personne: "INDIVIDUAL", individuel: "INDIVIDUAL", شخص: "INDIVIDUAL", stocke: "STOCK", stock: "STOCK", article: "STOCK", bien: "STOCK", marchandise: "STOCK", service: "SERVICE", prestation: "SERVICE", خدمة: "SERVICE" };
const UNIT: Record<string, string> = { u: "UNIT", unite: "UNIT", unit: "UNIT", piece: "UNIT", pc: "UNIT", pcs: "UNIT", kg: "KG", g: "G", t: "T", tonne: "T", l: "L", litre: "L", ml: "ML", m: "M", metre: "M", m2: "M2", m3: "M3", h: "HOUR", heure: "HOUR", hour: "HOUR", j: "DAY", jour: "DAY", day: "DAY", colis: "PACKAGE", paquet: "PACKAGE", package: "PACKAGE" };

/** Typed values that people write in many ways → the codes the forms send. */
export function mapValue(field: string, value: string): string {
  const v = value.trim();
  if (v === "") return "";
  if (field === "kind") return KIND[norm(v)] ?? v.toUpperCase();
  if (field === "unit") return UNIT[norm(v)] ?? v.toUpperCase();
  if (field === "expiryDate") return excelDate(v);
  return v;
}

/** 31/12/2027, 2027-12-31 or an Excel serial number (46752) → 2027-12-31. */
export function excelDate(v: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (fr) return `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
  if (/^\d{5}(\.\d+)?$/.test(v)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86_400_000).toISOString().slice(0, 10);
  return v;
}

/** Column index of each field from the header row; unknown headers are reported, never guessed. */
export function matchHeaders(type: ImportType, header: string[]) {
  const cols = IMPORT_TARGETS[type].columns;
  const index = new Map<string, number>();
  const unknown: string[] = [];
  header.forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    const col = cols.find((c) => norm(c.header) === n || norm(c.field) === n || c.aliases.some((a) => norm(a) === n));
    if (col && !index.has(col.field)) index.set(col.field, i);
    else unknown.push(h);
  });
  const missing = cols.filter((c) => c.required && !index.has(c.field)).map((c) => c.header);
  return { index, unknown, missing };
}
