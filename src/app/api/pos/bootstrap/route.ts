import type { NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { bootstrapPosSpec } from "@/modules/pos/specs";
import { posJson, rejectForeign, unauthenticated } from "@/modules/pos/http";

/** Sales-screen data (catalogue, session, series), also stored on the device for offline sales. */
export async function GET(req: NextRequest) {
  const foreign = rejectForeign(req);
  if (foreign) return foreign;
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return unauthenticated();
  }
  const p = req.nextUrl.searchParams;
  return posJson(await runAction(bootstrapPosSpec, ctx, { registerId: p.get("registerId") ?? "", deviceId: p.get("deviceId") ?? "" }));
}
