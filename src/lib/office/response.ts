import { NextResponse } from "next/server";

const TYPES: Record<string, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Download response for a generated file (never cached: it carries company data). */
export function fileResponse(body: string | Uint8Array, fileName: string) {
  const ext = fileName.split(".").pop() ?? "";
  return new NextResponse(typeof body === "string" ? body : Buffer.from(body), {
    headers: {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "content-disposition": `attachment; filename="${fileName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
