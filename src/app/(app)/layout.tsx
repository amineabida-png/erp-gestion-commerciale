import { redirect } from "next/navigation";
import { getRequestContext } from "@/platform/auth/request-context";
import { listUserTenants, NoActiveTenantError, UnauthenticatedError, type RequestContext } from "@/platform/auth/context";
import { appDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { buildNav } from "@/components/shell/nav-config";
import { AppShell } from "@/components/shell/app-shell";
import { Toaster } from "@/components/ui/toast";

// Every page under (app) requires a session AND an active membership, checked on each request.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  let ctx: RequestContext;
  try {
    ctx = await getRequestContext();
  } catch (e) {
    if (e instanceof UnauthenticatedError) redirect("/login");
    if (e instanceof NoActiveTenantError) redirect("/select-company");
    throw e;
  }
  const [user, tenants, modules] = await Promise.all([
    appDb.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } }),
    listUserTenants(ctx.userId),
    withTenant(ctx, (tx) => tx.tenantModule.findMany({ where: { enabled: true }, select: { moduleKey: true } })),
  ]);
  const sections = buildNav(ctx.permissions, new Set(modules.map((m) => m.moduleKey)));
  return (
    <>
      <AppShell sections={sections} tenants={tenants} activeTenantId={ctx.tenantId} userName={user.name}>
        {children}
      </AppShell>
      <Toaster />
    </>
  );
}
