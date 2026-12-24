import { deflateRawSync, inflateRawSync } from "node:zlib";
import { crc32 } from "@/modules/accounting/vat-xml";

// ZIP archives (APPNOTE 6.3): writing with deflate, reading "stored" and "deflate" entries. Enough for .xlsx files.

export function zip(files: { name: string; content: Uint8Array }[], date = new Date()): Uint8Array {
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const data = new Uint8Array(deflateRawSync(f.content));
    const crc = crc32(f.content);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 8, true);
    local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true); local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true); local.setUint32(22, f.content.length, true); local.setUint16(26, name.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint16(8, 0x0800, true);
    central.setUint16(10, 8, true); central.setUint16(12, dosTime, true); central.setUint16(14, dosDate, true); central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true); central.setUint32(24, f.content.length, true); central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    const l = concat([new Uint8Array(local.buffer), name, data]);
    locals.push(l);
    centrals.push(concat([new Uint8Array(central.buffer), name]));
    offset += l.length;
  }
  const dir = concat(centrals);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, dir.length, true); end.setUint32(16, offset, true);
  return concat([...locals, dir, new Uint8Array(end.buffer)]);
}

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export class ZipError extends Error {}

/** Reads the entries of an archive (limits guard against "zip bombs": entry count and uncompressed size). */
export function unzip(bytes: Uint8Array, limits = { maxEntries: 500, maxTotal: 50 * 1024 * 1024 }): Map<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError("not a zip");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  if (count > limits.maxEntries) throw new ZipError("too many entries");
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw new ZipError("bad directory");
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const usize = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const lho = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    total += usize;
    if (total > limits.maxTotal) throw new ZipError("too large");
    if (lho + 30 > bytes.length || v.getUint32(lho, true) !== 0x04034b50) throw new ZipError("bad entry");
    const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true);
    const raw = bytes.subarray(start, start + csize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) {
      const data = new Uint8Array(inflateRawSync(raw, { maxOutputLength: Math.max(usize, 1) }));
      out.set(name, data);
    } else throw new ZipError("unsupported method");
  }
  return out;
}
