import type { PaymentMethod, VatRegime } from "@/generated/prisma/client";
import type { RdRow } from "./vat";

// Relevé des déductions au format EDI de la DGI (cahier des charges « Simpl-TVA — relevé de déductions » v2.0 du
// 30/11/2017 et son exemple annexe 2, téléchargés du portail de la DGI le 23/12/2026) : un fichier XML déposé zippé
// par « Envoi EDI ». Décimaux avec un point ; dates AAAA-MM-JJ.

/** Codes du mode de paiement (balise <mp><id>) : 1 espèces, 2 chèque, 3 prélèvement, 4 virement, 5 effet, 6 compensation, 7 autres. */
export const RD_PAYMENT_CODE: Record<PaymentMethod, number> = { ESPECES: 1, CHEQUE: 2, VIREMENT: 4, EFFET: 5, CARTE: 7 };
/** Balise <regime> : 1 mensuel, 2 trimestriel. */
export const RD_REGIME_CODE: Record<VatRegime, number> = { MONTHLY: 1, QUARTERLY: 2 };

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const tag = (name: string, value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? `<${name}/>` : `<${name}>${esc(String(value))}</${name}>`);

export function buildRdXml(o: { ifNumber: string; year: number; period: number; regime: VatRegime; prorata: string; rows: RdRow[] }): string {
  const prorata = Number(o.prorata) === 100 ? null : o.prorata;
  const rows = o.rows.map((r, i) => [
    "<rd>",
    tag("ord", i + 1), tag("num", r.num), tag("des", r.des), tag("mht", r.mht), tag("tva", r.tva), tag("ttc", r.ttc),
    `<refF>${tag("if", r.if)}${tag("nom", r.supplier)}${tag("ice", r.ice)}</refF>`,
    tag("tx", r.rate), ...(prorata ? [tag("prorata", prorata)] : []),
    `<mp>${tag("id", RD_PAYMENT_CODE[r.method])}</mp>`, tag("dpai", r.paymentDate), tag("dfac", r.invoiceDate),
    "</rd>",
  ].join(""));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<DeclarationReleveDeduction>${tag("identifiantFiscal", o.ifNumber)}${tag("annee", o.year)}${tag("periode", o.period)}${tag("regime", RD_REGIME_CODE[o.regime])}<releveDeductions>${rows.join("")}</releveDeductions></DeclarationReleveDeduction>\n`;
}

// ── Archive ZIP (méthode « stored », sans compression) : le portail n'accepte que des fichiers zippés. ──
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Archive ZIP d'un seul fichier, non compressé. */
export function zipSingle(fileName: string, content: Uint8Array, date = new Date()): Uint8Array {
  const name = new TextEncoder().encode(fileName);
  const crc = crc32(content);
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
  local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true); local.setUint32(14, crc, true);
  local.setUint32(18, content.length, true); local.setUint32(22, content.length, true); local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint16(8, 0x0800, true);
  central.setUint16(10, 0, true); central.setUint16(12, dosTime, true); central.setUint16(14, dosDate, true); central.setUint32(16, crc, true);
  central.setUint32(20, content.length, true); central.setUint32(24, content.length, true); central.setUint16(28, name.length, true);
  central.setUint16(30, 0, true); central.setUint16(32, 0, true); central.setUint16(34, 0, true); central.setUint16(36, 0, true);
  central.setUint32(38, 0, true); central.setUint32(42, 0, true);
  const centralOffset = 30 + name.length + content.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
  end.setUint32(12, 46 + name.length, true); end.setUint32(16, centralOffset, true);
  const out = new Uint8Array(centralOffset + 46 + name.length + 22);
  let o = 0;
  for (const part of [new Uint8Array(local.buffer), name, content, new Uint8Array(central.buffer), name, new Uint8Array(end.buffer)]) { out.set(part, o); o += part.length; }
  return out;
}
