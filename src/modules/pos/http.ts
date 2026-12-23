import { NextResponse } from "next/server";
import type { ActionResult } from "@/platform/actions/errors";

const STATUS: Record<string, number> = { UNAUTHENTICATED: 401, FORBIDDEN: 403, MODULE_DISABLED: 403, READ_ONLY: 403, NOT_FOUND: 404, VALIDATION: 400, CONFLICT: 409, LIMIT_REACHED: 409 };

/** JSON answer of the sales-device API: the data, or { code, message, expected? } with the matching HTTP status. */
export function posJson<T>(res: ActionResult<T>): NextResponse {
  if (res.ok) return NextResponse.json(res.data, { headers: { "cache-control": "no-store" } });
  const expected = res.error.fieldErrors?.expected?.[0];
  return NextResponse.json(
    { code: res.error.code, message: res.error.messageKey, ...(expected ? { expected: Number(expected) } : {}) },
    { status: STATUS[res.error.code] ?? 500, headers: { "cache-control": "no-store" } },
  );
}

export const unauthenticated = () => NextResponse.json({ code: "UNAUTHENTICATED", message: "errors.unauthenticated" }, { status: 401, headers: { "cache-control": "no-store" } });

/** Header the sales screen puts on its calls. A link or a form from another site cannot add it (CORS preflight). */
export const POS_CLIENT_HEADER = "x-pos-client";

/** 403 for a call that does not come from the sales screen (the bootstrap binds the device: no plain cross-site GET). */
export function rejectForeign(req: Request): NextResponse | null {
  if (req.headers.get(POS_CLIENT_HEADER) === "1") return null;
  return NextResponse.json({ code: "FORBIDDEN", message: "errors.forbidden" }, { status: 403, headers: { "cache-control": "no-store" } });
}
