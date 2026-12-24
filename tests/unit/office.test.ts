import { describe, expect, it } from "vitest";
import { buildXlsx, readXlsx, XlsxError } from "@/lib/office/xlsx";
import { buildCsv, parseCsv } from "@/lib/office/csv";
import { unzip, zip } from "@/lib/office/zip";

describe("xlsx sans dépendance", () => {
  it("relit ce qu'il écrit : texte arabe, nombres, cellules vides, caractères XML", () => {
    const bytes = buildXlsx([{ name: "CA/clients", rows: [["Client", "CA HT"], ["شركة الأطلس", 1250.5], ["A & B <SARL>", null, "x"]] }]);
    expect(readXlsx(bytes)).toEqual([["Client", "CA HT"], ["شركة الأطلس", "1250.5"], ["A & B <SARL>", "", "x"]]);
  });
  it("une formule reste du texte", () => {
    const xml = new TextDecoder().decode(unzip(buildXlsx([{ name: "F", rows: [["=HYPERLINK(\"x\")"]] }])).get("xl/worksheets/sheet1.xml")!);
    expect(xml).not.toContain("<f>");
    expect(xml).toContain("t=\"inlineStr\"");
  });
  it("lit les chaînes partagées d'un classeur Excel", () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    const bytes = zip([
      { name: "xl/workbook.xml", content: enc(`<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`) },
      { name: "xl/_rels/workbook.xml.rels", content: enc(`<Relationships><Relationship Id="rId1" Type="t" Target="worksheets/sheet1.xml"/></Relationships>`) },
      { name: "xl/sharedStrings.xml", content: enc(`<sst><si><t>Nom</t></si><si><r><t>Ciment </t></r><r><t>CPJ 45</t></r></si></sst>`) },
      { name: "xl/worksheets/sheet1.xml", content: enc(`<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>12</v></c></row><row r="2"><c r="B2" t="s"><v>1</v></c></row></sheetData></worksheet>`) },
    ]);
    expect(readXlsx(bytes)).toEqual([["Nom", "", "12"], ["", "Ciment CPJ 45"]]);
  });
  it("refuse un fichier qui n'est pas un classeur", () => {
    expect(() => readXlsx(new TextEncoder().encode("pas un zip"))).toThrow(XlsxError);
  });
});

describe("CSV", () => {
  it("point-virgule, BOM, guillemets et formules neutralisées", () => {
    const csv = buildCsv([["Libellé", "Montant"], ["Vente; \"spécial\"", "1 200,50"], ["=1+1", -5]]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Vente; ""spécial"""');
    expect(csv).toContain("'=1+1;-5");
    expect(parseCsv(csv)).toEqual([["Libellé", "Montant"], ['Vente; "spécial"', "1 200,50"], ["'=1+1", "-5"]]);
  });
  it("détecte la virgule et ignore les lignes vides", () => {
    expect(parseCsv("a,b\r\n\r\n1,\"x,y\"\n")).toEqual([["a", "b"], ["1", "x,y"]]);
  });
});
