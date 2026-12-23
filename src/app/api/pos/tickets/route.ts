import type { NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { syncTicketSpec } from "@/modules/pos/specs";
import { posJson, rejectForeign, unauthenticated } from "@/modules/pos/http";

/** Receives one ticket from an offline-capable device (idempotent: a ticket sent twice is recorded once). */
export async function POST(req: NextRequest) {
  const foreign = rejectForeign(req);
  if (foreign) return foreign;
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return unauthenticated();
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return posJson({ ok: false, error: { code: "VALIDATION", messageKey: "errors.validation" } });
  }
  return posJson(await runAction(syncTicketSpec, ctx, body));
}
