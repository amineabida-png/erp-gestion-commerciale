import { NextResponse, type NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { getVatReturnSpec } from "@/modules/accounting/vat";
import { buildRdXml, zipSingle } from "@/modules/accounting/vat-xml";

/** Relevé des déductions de la période, XML de la DGI zippé, à déposer sur le portail SIMPL par « Envoi EDI ». */
export async function GET(req: NextRequest) {
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  const p = req.nextUrl.searchParams;
  const res = await runAction(getVatReturnSpec, ctx, { year: p.get("year"), period: p.get("period") });
  if (!res.ok) return new NextResponse(null, { status: res.error.code === "FORBIDDEN" || res.error.code === "MODULE_DISABLED" ? 404 : 400 });
  const v = res.data;
  const ifNumber = v.ifNumber;
  if (!ifNumber) return new NextResponse("Identifiant fiscal (IF) de l'entreprise manquant : renseignez-le dans Paramètres › Entreprise.", { status: 409, headers: { "content-type": "text/plain; charset=utf-8" } });
  const xml = buildRdXml({ ifNumber, year: v.year, period: v.period, regime: v.regime, prorata: v.prorata, rows: v.deductible.rows });
  const name = `releve-deductions-${v.year}-${String(v.period).padStart(2, "0")}`;
  const zip = zipSingle(`${name}.xml`, new TextEncoder().encode(xml));
  return new NextResponse(Buffer.from(zip), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}.zip"`, "cache-control": "no-store" },
  });
}
