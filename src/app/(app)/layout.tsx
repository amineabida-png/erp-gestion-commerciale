import { redirect } from "next/navigation";
import { getRequestContext } from "@/platform/auth/request-context";
import { listUserTenants, NoActiveTenantError, UnauthenticatedError, type RequestContext } from "@/platform/auth/context";
import { appDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { buildNav } from "@/components/shell/nav-config";
import { AppShell } from "@/components/shell/app-shell";
import { Toaster } from "@/components/ui/toast";
import { SupportBanner } from "@/components/shell/support-banner";
import { StatusBanner } from "@/components/shell/status-banner";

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
  const [user, memberTenants, { modules, tenantName }] = await Promise.all([
    appDb.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } }),
    listUserTenants(ctx.userId),
    withTenant(ctx, async (tx) => ({
      modules: await tx.tenantModule.findMany({ where: { enabled: true }, select: { moduleKey: true } }),
      tenantName: (await tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { name: true } })).name,
    })),
  ]);
  // A support agent is not a member: the switcher only shows the tenant being assisted.
  const tenants = ctx.isSupportSession ? [{ tenantId: ctx.tenantId, tenantName }] : memberTenants;
  const sections = buildNav(ctx.permissions, new Set(modules.map((m) => m.moduleKey)));
  return (
    <>
      {ctx.isSupportSession ? <SupportBanner tenantName={tenantName} /> : null}
      <StatusBanner status={ctx.tenantStatus} reason={ctx.statusReason} canSeeSubscription={ctx.permissions.has("settings.subscription.view")} />
      <AppShell sections={sections} tenants={tenants} activeTenantId={ctx.tenantId} userName={user.name}>
        {children}
      </AppShell>
      <Toaster />
    </>
  );
}
