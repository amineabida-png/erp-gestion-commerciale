import { NextResponse, type NextRequest } from "next/server";
import { handleApiRequest } from "@/modules/api/public";
import { trustedClientIp } from "@/platform/security/client-ip";

/** Public read API (wave D). Read only: other methods are refused by Next.js (405). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ resource: string }> }) {
  const { resource } = await params;
  const r = await handleApiRequest(resource, { method: "GET", authorization: req.headers.get("authorization"), params: req.nextUrl.searchParams, ip: trustedClientIp(req.headers) });
  return NextResponse.json(r.body, { status: r.status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...(r.headers ?? {}) } });
}
