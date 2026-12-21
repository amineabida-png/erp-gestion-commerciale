import { getRequestContext } from "@/platform/auth/request-context";
import { withTenant } from "@/platform/db/tenant";
import { readTenantFile } from "@/platform/files/storage";
import { recordSupportPageView } from "@/platform/support/audit";

// Serves the active tenant's logo only; any other key or tenant gets 404.
export async function GET() {
  let ctx;
  try {
    ctx = await getRequestContext();
  } catch {
    return new Response(null, { status: 404 });
  }
  await recordSupportPageView(ctx, "/api/files/logo");
  const profile = await withTenant(ctx, (tx) => tx.companyProfile.findFirst({ select: { logoFileKey: true } }));
  const file = profile?.logoFileKey ? await readTenantFile(ctx.tenantId, profile.logoFileKey) : null;
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.contentType,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
