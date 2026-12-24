import { NextResponse, type NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { can } from "@/platform/permissions/can";
import { buildXlsx } from "@/lib/office/xlsx";
import { fileResponse } from "@/lib/office/response";
import { IMPORT_TARGETS, IMPORT_TYPES, type ImportType } from "@/modules/imports/columns";

/** Empty Excel template (header row only) for an import type. */
export async function GET(req: NextRequest) {
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  const type = req.nextUrl.searchParams.get("type") as ImportType;
  if (!can(ctx.permissions, "data.imports.create") || !(IMPORT_TYPES as readonly string[]).includes(type)) return new NextResponse(null, { status: 404 });
  const cols = IMPORT_TARGETS[type].columns.filter((c) => c.field !== "purchasePriceHt" || can(ctx.permissions, "catalog.costs.view"));
  return fileResponse(buildXlsx([{ name: "Import", rows: [cols.map((c) => c.header)], widths: cols.map((c) => Math.max(14, c.header.length + 2)) }]), `modele-import-${type}.xlsx`);
}
