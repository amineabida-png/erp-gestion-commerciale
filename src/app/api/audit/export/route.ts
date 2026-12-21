import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { exportAuditSpec } from "@/modules/audit/specs";

export async function GET() {
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return new Response(null, { status: 401 });
  }
  const res = await runAction(exportAuditSpec, ctx, {});
  if (!res.ok) return new Response(null, { status: res.error.code === "FORBIDDEN" ? 403 : 500 });
  return new Response(res.data, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="journal-audit-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
