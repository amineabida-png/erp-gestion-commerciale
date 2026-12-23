import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/platform/actions/define-action";
import { platformDb } from "@/platform/admin/db";
import { casablancaToday } from "@/platform/fiscal/rates";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { salesWorkflow } from "@/modules/sales/documents/validate";
import { createPaymentSpec } from "@/modules/sales/payments/specs";
import { createSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { purchaseSpecs } from "@/modules/purchases/documents/specs";
import { purchaseWorkflow } from "@/modules/purchases/documents/validate";
import { createSupplierPaymentSpec } from "@/modules/purchases/payments/specs";
import { createExpenseSpec } from "@/modules/expenses/specs";
import { closeFiscalYearSpec, createFiscalYearSpec, reopenFiscalYearSpec } from "@/modules/settings/fiscal-years/specs";
import { createManualEntrySpec, reverseManualEntrySpec } from "@/modules/accounting/manual";
import { getGeneralLedgerSpec, listAccountsSpec } from "@/modules/accounting/ledger";
import { autoLetterSpec, letterLinesSpec, letteringCode, listLetterableLinesSpec, unletterSpec } from "@/modules/accounting/lettering";
import { getBankStatementSpec, importBankStatementSpec, matchBankLineSpec, unmatchBankLineSpec } from "@/modules/accounting/bank";
import { parseAmount, parseBankCsv, parseDate } from "@/modules/accounting/bank-csv";
import { getBalanceSheetSpec, getIncomeStatementSpec } from "@/modules/accounting/statements";
import { fileVatReturnSpec, getVatReturnSpec, listVatReturnsSpec, updateVatSettingsSpec } from "@/modules/accounting/vat";
import { buildRdXml, crc32, zipSingle } from "@/modules/accounting/vat-xml";
import { memberContext } from "../helpers/context";
import { code, dataOf, msg, salesCompany } from "../helpers/sales";

let A: Awaited<ReturnType<typeof salesCompany>>;
let supplier: string;
const TODAY = casablancaToday().toISOString().slice(0, 10);
const Y = casablancaToday().getUTCFullYear();
const PY = Y - 1; // exercice précédent, créé par le test : ses périodes de TVA sont terminées
const dmy = (iso: string) => iso.split("-").reverse().join("/");

async function invoice(date: string, ht = "1000") {
  const id = dataOf(await runAction(salesSpecs.INVOICE.createDraft, A.ctx, {
    customerId: A.customer, date, paymentMode: "VIREMENT",
    lines: [{ productId: A.product, description: "Ciment 35 kg", unit: "UNIT", quantity: "1", unitPriceHt: ht, discountPercent: "0", vatCode: "VAT_20" }],
  })).id;
  dataOf(await runAction(salesWorkflow.INVOICE.validate, A.ctx, { id }));
  return id;
}
async function supplierInvoice(date: string, ht = "500", reference = "FA-778") {
  const id = dataOf(await runAction(purchaseSpecs.INVOICE.createDraft, A.ctx, {
    supplierId: supplier, date, supplierReference: reference,
    lines: [{ productId: A.product, description: "Ciment 35 kg", unit: "UNIT", quantity: "1", unitPriceHt: ht, discountPercent: "0", vatCode: "VAT_20" }],
  })).id;
  dataOf(await runAction(purchaseWorkflow.INVOICE.validate, A.ctx, { id }));
  return id;
}

/** Base de test seulement : les taux du référentiel (en vigueur depuis 2026) recopiés au 1er janvier de l'exercice précédent. */
async function vatRulesFromPreviousYear() {
  const { FISCAL_SEED } = await import("../../prisma/fiscal-seed-data");
  const effectiveFrom = new Date(`${PY}-01-01T00:00:00Z`);
  for (const r of FISCAL_SEED.vat) {
    if (new Date(`${r.effectiveFrom}T00:00:00Z`) <= effectiveFrom) continue;
    // Copie limitée à l'année précédente : elle ne doit pas doubler les taux en vigueur aujourd'hui (autres tests).
    const effectiveTo = new Date(`${PY}-12-31T00:00:00Z`);
    await platformDb.taxRule.upsert({ where: { code_effectiveFrom: { code: r.code, effectiveFrom } }, update: { effectiveTo }, create: { ...r, effectiveFrom, effectiveTo } });
  }
}

beforeAll(async () => {
  A = await salesCompany();
  await vatRulesFromPreviousYear();
  supplier = dataOf(await runAction(createSupplierSpec, A.ctx, { name: "Matériaux Atlas SARL", ice: "001525362000088", ifNumber: "40123456", city: "Casablanca" })).id;
  dataOf(await runAction(createFiscalYearSpec, A.ctx, { code: String(PY), startDate: `${PY}-01-01`, endDate: `${PY}-12-31` }));
});

describe("plan comptable", () => {
  it("contient les comptes CGNC et se filtre par code ou libellé", async () => {
    const all = dataOf(await runAction(listAccountsSpec, A.ctx, {}));
    expect(all.length).toBeGreaterThan(800);
    const banks = dataOf(await runAction(listAccountsSpec, A.ctx, { q: "5141" }));
    expect(banks[0]).toMatchObject({ code: "5141", postable: true });
    const capital = dataOf(await runAction(listAccountsSpec, A.ctx, { q: "capital social" }));
    expect(capital.map((a) => a.code)).toContain("1111");
    expect(dataOf(await runAction(listAccountsSpec, A.ctx, { cls: "6" })).every((a) => a.code.startsWith("6"))).toBe(true);
  });
});

describe("saisie manuelle", () => {
  it("une écriture équilibrée reçoit un numéro du journal choisi", async () => {
    const e = dataOf(await runAction(createManualEntrySpec, A.ctx, {
      journal: "OD", date: TODAY, label: "Apport en compte courant",
      lines: [{ account: "5141", debit: "10 000,00", credit: "" }, { account: "4463", debit: "", credit: "10000" }],
    }));
    expect(e.number).toMatch(new RegExp(`^OD-${Y}-\\d{5}$`));
    const lines = await platformDb.journalLine.findMany({ where: { entryId: e.id }, orderBy: { position: "asc" } });
    expect(lines.map((l) => `${l.accountCode} ${l.debit.toFixed(2)} ${l.credit.toFixed(2)}`)).toEqual(["5141 10000.00 0.00", "4463 0.00 10000.00"]);
  });

  it("déséquilibrée, compte inconnu, ligne à deux côtés ou journal AN → refusés", async () => {
    const base = { journal: "OD", date: TODAY, label: "Test" };
    expect(msg(await runAction(createManualEntrySpec, A.ctx, { ...base, lines: [{ account: "5141", debit: "100" }, { account: "4463", credit: "90" }] }))).toBe("errors.entry_unbalanced");
    const unknown = await runAction(createManualEntrySpec, A.ctx, { ...base, lines: [{ account: "5999", debit: "100" }, { account: "4463", credit: "100" }] });
    expect(!unknown.ok && unknown.error.fieldErrors?.["lines.0.account"]).toEqual(["errors.account_unknown"]);
    const both = await runAction(createManualEntrySpec, A.ctx, { ...base, lines: [{ account: "5141", debit: "100", credit: "100" }, { account: "4463", credit: "100" }] });
    expect(!both.ok && both.error.fieldErrors?.["lines.0.debit"]).toEqual(["errors.entry_line_one_side"]);
    expect(code(await runAction(createManualEntrySpec, A.ctx, { ...base, journal: "AN", lines: [{ account: "5141", debit: "1" }, { account: "4463", credit: "1" }] }))).toBe("VALIDATION");
    // Une rubrique (2 ou 3 chiffres) ne reçoit pas d'écriture.
    expect(code(await runAction(createManualEntrySpec, A.ctx, { ...base, lines: [{ account: "51", debit: "1" }, { account: "4463", credit: "1" }] }))).toBe("VALIDATION");
  });

  it("un client ne se met que sur un compte 342x", async () => {
    const r = await runAction(createManualEntrySpec, A.ctx, { journal: "OD", date: TODAY, label: "x", lines: [{ account: "5141", debit: "5", customerId: A.customer }, { account: "4463", credit: "5" }] });
    expect(!r.ok && r.error.fieldErrors?.["lines.0.customerId"]).toEqual(["errors.entry_third_party_account"]);
  });

  it("contre-passation : lignes inversées, une seule fois, jamais d'une écriture générée", async () => {
    const e = dataOf(await runAction(createManualEntrySpec, A.ctx, { journal: "OD", date: TODAY, label: "Erreur", lines: [{ account: "6147", debit: "50" }, { account: "5141", credit: "50" }] }));
    const r = dataOf(await runAction(reverseManualEntrySpec, A.ctx, { id: e.id }));
    const lines = await platformDb.journalLine.findMany({ where: { entryId: r.id }, orderBy: { position: "asc" } });
    expect(lines.map((l) => `${l.accountCode} ${l.debit.toFixed(2)} ${l.credit.toFixed(2)}`)).toEqual(["6147 0.00 50.00", "5141 50.00 0.00"]);
    expect(msg(await runAction(reverseManualEntrySpec, A.ctx, { id: e.id }))).toBe("errors.entry_already_reversed");
    const inv = await invoice(TODAY);
    const generated = await platformDb.journalEntry.findFirstOrThrow({ where: { tenantId: A.tenantId, sourceType: "INVOICE", sourceId: inv } });
    expect(msg(await runAction(reverseManualEntrySpec, A.ctx, { id: generated.id }))).toBe("errors.entry_not_reversible");
  });

  it("le comptable externe ne saisit pas", async () => {
    const ext = await memberContext(A.tenantId, "external_accountant");
    expect(code(await runAction(createManualEntrySpec, ext.ctx, { journal: "OD", date: TODAY, label: "x", lines: [{ account: "5141", debit: "1" }, { account: "4463", credit: "1" }] }))).toBe("FORBIDDEN");
    expect(code(await runAction(getGeneralLedgerSpec, ext.ctx, { account: "5141" }))).toBe("OK");
  });
});

describe("grand livre", () => {
  it("solde progressif et report à nouveau avant la période", async () => {
    const l = dataOf(await runAction(getGeneralLedgerSpec, A.ctx, { account: "5141", from: TODAY, to: TODAY }));
    expect(l.opening).toBe("0.00");
    expect(l.lines[0]).toMatchObject({ debit: "10000.00", balance: "10000.00" });
    expect(l.closing).toBe("10000.00"); // apport 10 000, erreur 50 puis contre-passation
    expect(l.totalDebit).toBe("10050.00");
  });
  it("fin avant début → VALIDATION", async () => {
    expect(code(await runAction(getGeneralLedgerSpec, A.ctx, { account: "5141", from: "2030-02-01", to: "2030-01-01" }))).toBe("VALIDATION");
  });
});

describe("lettrage", () => {
  it("facture et règlement du même client se lettrent ; un total non soldé est refusé", async () => {
    const inv = await invoice(TODAY, "500"); // 600 TTC
    dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: A.customer, date: TODAY, method: "VIREMENT", reference: "VIR-77", amount: "600", allocations: [{ invoiceId: inv, amount: "600" }] }));
    const open = dataOf(await runAction(listLetterableLinesSpec, A.ctx, { account: "3421", thirdId: A.customer }));
    const debit = open.lines.find((l) => l.debit === "600.00")!;
    const credit = open.lines.find((l) => l.credit === "600.00")!;
    const other = open.lines.find((l) => l.debit === "1200.00")!;
    expect(msg(await runAction(letterLinesSpec, A.ctx, { lineIds: [other.id, credit.id] }))).toBe("errors.lettering_unbalanced");
    const l = dataOf(await runAction(letterLinesSpec, A.ctx, { lineIds: [debit.id, credit.id] }));
    expect(l.code).toBe("A");
    expect(msg(await runAction(letterLinesSpec, A.ctx, { lineIds: [debit.id, credit.id] }))).toBe("errors.lettering_already");
    const after = dataOf(await runAction(listLetterableLinesSpec, A.ctx, { account: "3421", thirdId: A.customer }));
    expect(after.lines.map((x) => x.id)).not.toContain(debit.id);
    const ledger = dataOf(await runAction(getGeneralLedgerSpec, A.ctx, { account: "3421" }));
    expect(ledger.lines.find((x) => x.id === debit.id)?.lettering).toBe("A");
    dataOf(await runAction(unletterSpec, A.ctx, { id: l.id }));
    const again = dataOf(await runAction(listLetterableLinesSpec, A.ctx, { account: "3421", thirdId: A.customer }));
    expect(again.lines.map((x) => x.id)).toContain(debit.id);
    // Un code libéré par un délettrage est repris.
    expect(dataOf(await runAction(letterLinesSpec, A.ctx, { lineIds: [debit.id, credit.id] })).code).toBe("A");
  });

  it("lettrage automatique d'un tiers soldé ; codes A…Z puis AA", async () => {
    expect([1, 26, 27, 52, 703].map(letteringCode)).toEqual(["A", "Z", "AA", "AZ", "AAA"]);
    const inv = await invoice(TODAY, "100");
    dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: A.customer, date: TODAY, method: "VIREMENT", reference: "VIR-78", amount: "120", allocations: [{ invoiceId: inv, amount: "120" }] }));
    // Les factures restantes ne sont pas réglées : le tiers n'est pas soldé, rien n'est lettré.
    expect(dataOf(await runAction(autoLetterSpec, A.ctx, { account: "3421" })).count).toBe(0);
  });

  it("le comptable externe consulte mais ne lettre pas", async () => {
    const ext = await memberContext(A.tenantId, "external_accountant");
    expect(code(await runAction(listLetterableLinesSpec, ext.ctx, { account: "4411" }))).toBe("OK");
    expect(code(await runAction(autoLetterSpec, ext.ctx, { account: "4411" }))).toBe("FORBIDDEN");
  });
});

describe("relevé bancaire", () => {
  it("lecture CSV : séparateurs, dates, montants, colonnes débit/crédit", () => {
    expect(parseAmount("1 234,56")).toBe("1234.56");
    expect(parseAmount("1.234,56")).toBe("1234.56");
    expect(parseAmount("-12,5")).toBe("-12.50");
    expect(parseAmount("(30)")).toBe("-30.00");
    expect(parseAmount("abc")).toBeNull();
    expect(parseDate("31/12/2026")).toBe("2026-12-31");
    expect(parseDate("2026-02-30")).toBeNull();
    const r = parseBankCsv("Date;Libellé;Débit;Crédit\n05/01/2027;VIR RECU CLIENT;;1 200,00\n06/01/2027;FRAIS TENUE;15,00;\n");
    expect(r).toEqual({ errors: [], lines: [
      { date: "2027-01-05", label: "VIR RECU CLIENT", reference: null, amount: "1200.00" },
      { date: "2027-01-06", label: "FRAIS TENUE", reference: null, amount: "-15.00" },
    ] });
    expect(parseBankCsv("Date,Description,Amount\n2027-01-05,\"Prélèvement, eau\",-99.5\n").lines[0]).toMatchObject({ label: "Prélèvement, eau", amount: "-99.50" });
    expect(parseBankCsv("Foo;Bar\n1;2").errors[0].key).toBe("errors.bank_csv_columns");
    expect(parseBankCsv("Date;Libellé;Montant\n99/99/2027;x;1").errors[0]).toEqual({ row: 2, key: "errors.bank_csv_date" });
  });

  it("import : pointage automatique par montant, pointage manuel et état de rapprochement", async () => {
    const csv = `Date;Libellé;Référence;Débit;Crédit\n${dmy(TODAY)};VERSEMENT APPORT;A1;;10 000,00\n${dmy(TODAY)};VIR CLIENT;VIR-77;;600,00\n${dmy(TODAY)};FRAIS BANCAIRES;;12,00;\n`;
    const r = dataOf(await runAction(importBankStatementSpec, A.ctx, { fileName: "releve.csv", content: csv, endBalance: "10588" }));
    expect(r).toMatchObject({ lines: 3, matched: 2 });
    const st = dataOf(await runAction(getBankStatementSpec, A.ctx, { id: r.id }));
    expect(st.lines.map((l) => !!l.match)).toEqual([true, true, false]);
    // 5141 : 10 000 + 600 + 120 (VIR-78) ; non relevé 120 ; frais non comptabilisés −12.
    expect(st.reconciliation).toEqual({ bookBalance: "10720.00", bookNotOnStatement: "120.00", statementNotInBook: "-12.00", computedBankBalance: "10588.00", difference: "0.00" });
    const vir78 = st.unmatchedBook.find((b) => b.amount === "120.00")!;
    expect(msg(await runAction(matchBankLineSpec, A.ctx, { bankLineId: st.lines[2].id, journalLineId: vir78.id }))).toBe("errors.bank_amount_mismatch");
    expect(msg(await runAction(matchBankLineSpec, A.ctx, { bankLineId: st.lines[0].id, journalLineId: vir78.id }))).toBe("errors.bank_already_matched");
    dataOf(await runAction(unmatchBankLineSpec, A.ctx, { bankLineId: st.lines[1].id }));
    expect(dataOf(await runAction(getBankStatementSpec, A.ctx, { id: r.id })).lines[1].match).toBeNull();
  });

  it("un fichier illisible est refusé sans rien enregistrer", async () => {
    const before = await platformDb.bankStatement.count({ where: { tenantId: A.tenantId } });
    expect(msg(await runAction(importBankStatementSpec, A.ctx, { fileName: "x.csv", content: "n'importe quoi" }))).toBe("errors.bank_csv_empty");
    expect(await platformDb.bankStatement.count({ where: { tenantId: A.tenantId } })).toBe(before);
  });
});

describe("déclaration de TVA (exercice précédent, mensuelle, à l'encaissement)", () => {
  it("collectée sur l'encaissé, déductible sur le payé, frais de réception exclus, puis dépôt", async () => {
    dataOf(await runAction(updateVatSettingsSpec, A.ctx, { regime: "MONTHLY", basis: "ENCAISSEMENT", prorata: "100" }));
    const inv = await invoice(`${PY}-11-05`, "1000"); // 1 200 TTC, 200 de TVA
    dataOf(await runAction(createPaymentSpec, A.ctx, { customerId: A.customer, date: `${PY}-11-20`, method: "VIREMENT", reference: "VIR-1", amount: "600", allocations: [{ invoiceId: inv, amount: "600" }] }));
    const sinv = await supplierInvoice(`${PY}-11-03`, "500"); // 600 TTC, 100 de TVA
    dataOf(await runAction(createSupplierPaymentSpec, A.ctx, { supplierId: supplier, date: `${PY}-11-10`, method: "VIREMENT", reference: "VIR-S1", amount: "600", allocations: [{ invoiceId: sinv, amount: "600" }] }));
    dataOf(await runAction(createExpenseSpec, A.ctx, { date: `${PY}-11-12`, category: "TELECOM", label: "Abonnement internet", amountHt: "200", vatCode: "VAT_20", vatRecoverable: true, method: "VIREMENT", reference: "VIR-T" }));
    dataOf(await runAction(createExpenseSpec, A.ctx, { date: `${PY}-11-13`, category: "TRAVEL", label: "Déjeuner client", amountHt: "250", vatCode: "VAT_10", vatRecoverable: true, method: "VIREMENT", reference: "VIR-R" }));

    const v = dataOf(await runAction(getVatReturnSpec, A.ctx, { year: PY, period: 11 }));
    expect(v.collected.rows).toEqual([{ rate: "20.00", base: "500.00", vat: "100.00" }]);
    expect(v.deductible).toMatchObject({ purchases: "100.00", services: "40.00", gross: "140.00", afterProrata: "140.00" });
    expect(v.deductible.nonDeductible).toEqual([expect.objectContaining({ reason: "travel", vat: "25.00" })]);
    expect(v).toMatchObject({ previousCredit: "0.00", due: "0.00", carriedCredit: "40.00", canFile: true, filed: null });
    expect(v.deductible.rows[0]).toMatchObject({ num: "FA-778", if: "40123456", ice: "001525362000088", mht: "500.00", tva: "100.00", ttc: "600.00", rate: "20.00", method: "VIREMENT", paymentDate: `${PY}-11-10`, invoiceDate: `${PY}-11-03` });

    // Période en cours : pas de dépôt avant la fin.
    const now = casablancaToday();
    expect(dataOf(await runAction(getVatReturnSpec, A.ctx, { year: Y, period: now.getUTCMonth() + 1 })).blocker).toBe("errors.vat_period_not_ended");

    const f = dataOf(await runAction(fileVatReturnSpec, A.ctx, { year: PY, period: 11 }));
    expect(f.entryNumber).toMatch(new RegExp(`^OD-${PY}-\\d{5}$`));
    const e = await platformDb.journalEntry.findFirstOrThrow({ where: { id: (await platformDb.vatReturn.findUniqueOrThrow({ where: { id: f.id } })).entryId! }, include: { lines: { orderBy: { position: "asc" } } } });
    expect(e.lines.map((l) => `${l.accountCode} ${l.debit.toFixed(2)} ${l.credit.toFixed(2)}`)).toEqual(["4455 100.00 0.00", "34552 0.00 140.00", "3456 40.00 0.00"]);
    expect(msg(await runAction(fileVatReturnSpec, A.ctx, { year: PY, period: 11 }))).toBe("errors.vat_already_filed");
    // Une période antérieure ne se dépose plus après une période postérieure.
    expect(dataOf(await runAction(getVatReturnSpec, A.ctx, { year: PY, period: 10 })).blocker).toBe("errors.vat_later_filed");
    // Le crédit est reporté sur la période suivante ; la déclaration déposée garde ses montants.
    const dec = dataOf(await runAction(getVatReturnSpec, A.ctx, { year: PY, period: 12 }));
    expect(dec).toMatchObject({ previousCredit: "40.00", carriedCredit: "40.00" });
    expect(dataOf(await runAction(getVatReturnSpec, A.ctx, { year: PY, period: 11 })).filed?.entryNumber).toBe(f.entryNumber);
    expect(dataOf(await runAction(listVatReturnsSpec, A.ctx, {}))).toHaveLength(1);
  });

  it("à la date des débits : factures de la période, encaissées ou non", async () => {
    dataOf(await runAction(updateVatSettingsSpec, A.ctx, { regime: "MONTHLY", basis: "DEBIT", prorata: "80" }));
    const v = dataOf(await runAction(getVatReturnSpec, A.ctx, { year: PY, period: 12 }));
    expect(v.collected.total).toBe("0.00");
    const nov = await platformDb.salesDocument.count({ where: { tenantId: A.tenantId, type: "INVOICE", date: { gte: new Date(`${PY}-11-01`), lte: new Date(`${PY}-11-30`) } } });
    expect(nov).toBe(1);
    expect(v.prorata).toBe("80.00");
    const bad = await runAction(updateVatSettingsSpec, A.ctx, { regime: "MONTHLY", basis: "DEBIT", prorata: "120" });
    expect(!bad.ok && bad.error.fieldErrors?.prorata).toEqual(["errors.vat_prorata"]);
    dataOf(await runAction(updateVatSettingsSpec, A.ctx, { regime: "MONTHLY", basis: "ENCAISSEMENT", prorata: "100" }));
  });

  it("relevé des déductions : XML de la DGI et archive ZIP valide", () => {
    const xml = buildRdXml({ ifNumber: "12345678", year: 2026, period: 11, regime: "MONTHLY", prorata: "100.00", rows: [
      { source: "SP:1", num: "FA-778", des: "Ciment & sable", supplier: "Atlas", if: "40123456", ice: "001525362000088", mht: "500.00", tva: "100.00", ttc: "600.00", rate: "20.00", method: "VIREMENT", paymentDate: "2026-11-10", invoiceDate: "2026-11-03", kind: "purchases" },
    ] });
    expect(xml).toContain("<identifiantFiscal>12345678</identifiantFiscal><annee>2026</annee><periode>11</periode><regime>1</regime>");
    expect(xml).toContain("<rd><ord>1</ord><num>FA-778</num><des>Ciment &amp; sable</des><mht>500.00</mht><tva>100.00</tva><ttc>600.00</ttc><refF><if>40123456</if><nom>Atlas</nom><ice>001525362000088</ice></refF><tx>20.00</tx><mp><id>4</id></mp><dpai>2026-11-10</dpai><dfac>2026-11-03</dfac></rd>");
    expect(xml).not.toContain("<prorata>");
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const zip = zipSingle("rd.xml", new TextEncoder().encode(xml));
    expect([...zip.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(new TextDecoder().decode(zip.slice(30 + 6, 30 + 6 + 38))).toBe('<?xml version="1.0" encoding="UTF-8"?>');
  });
});

describe("états de synthèse et clôture", () => {
  it("le bilan est équilibré et le CPC dégage le résultat de l'exercice", async () => {
    const fy = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: A.tenantId, code: String(PY) } });
    const bs = dataOf(await runAction(getBalanceSheetSpec, A.ctx, { fiscalYearId: fy.id }));
    expect(bs.totalActif).toBe(bs.totalPassif);
    const cpc = dataOf(await runAction(getIncomeStatementSpec, A.ctx, { fiscalYearId: fy.id }));
    const row = (k: string) => cpc.rows.find((r) => r.key === k)!.amount;
    // Produits 1 000 (vente) ; charges 500 (achat) + 200 (télécom) + 250 (réception) : bénéfice 50.
    expect(row("I")).toBe("1000.00");
    expect(bs.result).toBe("50.00");
    expect(row("XIII")).toBe(bs.result);
    expect(Number(row("III"))).toBe(Number(row("I")) - Number(row("II")));
  });

  it("clôture : à-nouveaux dans l'exercice suivant, exercice verrouillé ; réouverture par l'administrateur", async () => {
    const fy = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: A.tenantId, code: String(PY) } });
    const result = dataOf(await runAction(getBalanceSheetSpec, A.ctx, { fiscalYearId: fy.id })).result;
    const c = dataOf(await runAction(closeFiscalYearSpec, A.ctx, { id: fy.id }));
    expect(c.result).toBe(result);
    expect(c.openingNumber).toMatch(new RegExp(`^AN-${Y}-00001$`));
    const an = await platformDb.journalEntry.findFirstOrThrow({ where: { tenantId: A.tenantId, sourceType: "OPENING", sourceId: fy.id }, include: { lines: true } });
    expect(an.date.toISOString().slice(0, 10)).toBe(`${Y}-01-01`);
    const r = an.lines.find((l) => l.accountCode === "1191")!;
    expect(r.credit.minus(r.debit).toFixed(2)).toBe(Number(result).toFixed(2));
    expect(an.lines.some((l) => /^[67]/.test(l.accountCode))).toBe(false);
    // Le client garde son solde détaillé.
    expect(an.lines.some((l) => l.accountCode === "3421" && l.customerId === A.customer)).toBe(true);
    // Exercice verrouillé : plus d'écriture à ses dates.
    expect(msg(await runAction(createManualEntrySpec, A.ctx, { journal: "OD", date: `${PY}-12-31`, label: "Tardive", lines: [{ account: "6147", debit: "10" }, { account: "5141", credit: "10" }] }))).toBe("errors.fiscal_year_closed");
    // Bilan d'ouverture = bilan de clôture.
    const cur = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: A.tenantId, code: String(Y) } });
    const bs = dataOf(await runAction(getBalanceSheetSpec, A.ctx, { fiscalYearId: cur.id }));
    expect(bs.previous?.code).toBe(String(PY));

    const gm = await memberContext(A.tenantId, "accountant");
    expect(code(await runAction(reopenFiscalYearSpec, gm.ctx, { id: fy.id }))).toBe("FORBIDDEN");
    dataOf(await runAction(reopenFiscalYearSpec, A.ctx, { id: fy.id }));
    dataOf(await runAction(createManualEntrySpec, A.ctx, { journal: "OD", date: `${PY}-12-31`, label: "Frais oubliés", lines: [{ account: "6147", debit: "10" }, { account: "5141", credit: "10" }] }));
    const c2 = dataOf(await runAction(closeFiscalYearSpec, A.ctx, { id: fy.id }));
    expect(c2.openingNumber).toMatch(new RegExp(`^AN-${Y}-00002$`));
    const adj = await platformDb.journalEntry.findFirstOrThrow({ where: { tenantId: A.tenantId, sourceType: "OPENING_2", sourceId: fy.id }, include: { lines: { orderBy: { accountCode: "asc" } } } });
    // Seul l'écart est repris : 10 de moins en banque et 10 de moins de résultat.
    expect(adj.lines.map((l) => `${l.accountCode} ${l.debit.toFixed(2)} ${l.credit.toFixed(2)}`).sort()).toEqual(
      ["1191 10.00 0.00", "5141 0.00 10.00"],
    );
  });

  it("clôturer l'exercice courant avant le précédent → CONFLICT", async () => {
    const B = await salesCompany();
    dataOf(await runAction(createFiscalYearSpec, B.ctx, { code: String(PY), startDate: `${PY}-01-01`, endDate: `${PY}-12-31` }));
    const cur = await platformDb.fiscalYear.findFirstOrThrow({ where: { tenantId: B.tenantId, code: String(Y) } });
    expect(msg(await runAction(closeFiscalYearSpec, B.ctx, { id: cur.id }))).toBe("errors.fiscalYearEarlierOpen");
  });
});
