import type { NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { getPosBootstrapSpec } from "@/modules/pos/specs";
import { posJson, unauthenticated } from "@/modules/pos/http";

/** Sales-screen data (catalogue, session, series), also stored on the device for offline sales. */
export async function GET(req: NextRequest) {
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return unauthenticated();
  }
  const p = req.nextUrl.searchParams;
  return posJson(await runAction(getPosBootstrapSpec, ctx, { registerId: p.get("registerId") ?? "", deviceId: p.get("deviceId") ?? "" }));
}
