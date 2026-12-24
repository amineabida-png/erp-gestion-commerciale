import { NextResponse, type NextRequest } from "next/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { runAction } from "@/platform/actions/define-action";
import { attachmentSpecs, isAttachmentTarget } from "@/modules/attachments/specs";

/** Downloads an attachment with the rights of the object it belongs to (404 otherwise: no hint that it exists). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ target: string; id: string }> }) {
  const { target, id } = await params;
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  if (!isAttachmentTarget(target)) return new NextResponse(null, { status: 404 });
  const res = await runAction(attachmentSpecs[target].content, ctx, { id });
  if (!res.ok) return new NextResponse(null, { status: 404 });
  const { fileName, mimeType, content } = res.data;
  const inline = req.nextUrl.searchParams.get("inline") === "1";
  return new NextResponse(Buffer.from(content), {
    headers: {
      "content-type": mimeType,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${fileName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "cache-control": "private, no-store",
    },
  });
}
