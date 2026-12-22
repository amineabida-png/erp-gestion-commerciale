import { NextResponse, type NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { exportEntriesSpec } from "@/modules/accounting/specs";

/** Journal export (CSV, UTF-8 with BOM so spreadsheet software reads accents and Arabic correctly). */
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
  return new NextResponse(`\uFEFF${res.data}`, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="journal-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" },
  });
}
