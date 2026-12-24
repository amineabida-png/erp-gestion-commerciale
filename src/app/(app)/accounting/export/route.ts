import { NextResponse, type NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { ENTRY_EXPORT_HEADER, exportEntriesSpec } from "@/modules/accounting/specs";
import { buildCsv } from "@/lib/office/csv";
import { buildXlsx } from "@/lib/office/xlsx";
import { fileResponse } from "@/lib/office/response";

/**
 * Journal export for the accountant: CSV (UTF-8 with BOM, ";" separator, decimal comma) or Excel (.xlsx, numbers as
 * numbers). One row per entry line with the third party and the lettering code.
 */
export async function GET(req: NextRequest) {
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  const p = req.nextUrl.searchParams;
  const iso = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const res = await runAction(exportEntriesSpec, ctx, { from: iso(p.get("from")), to: iso(p.get("to")), journal: p.get("journal") ?? undefined });
  if (!res.ok) return new NextResponse(null, { status: res.error.code === "FORBIDDEN" || res.error.code === "MODULE_DISABLED" ? 404 : 400 });
  const name = `journal-${new Date().toISOString().slice(0, 10)}`;
  if (p.get("format") === "xlsx") {
    return fileResponse(buildXlsx([{ name: "Journal", rows: [ENTRY_EXPORT_HEADER, ...res.data], widths: [8, 16, 11, 10, 34, 12, 28, 40, 13, 13, 9] }]), `${name}.xlsx`);
  }
  const comma = (n: number) => n.toFixed(2).replace(".", ",");
  return fileResponse(buildCsv([ENTRY_EXPORT_HEADER, ...res.data.map((r) => [...r.slice(0, 8), comma(r[8]), comma(r[9]), r[10]])]), `${name}.csv`);
}
