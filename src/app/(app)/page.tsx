import { getFormatter, getTranslations } from "next-intl/server";
import { LayoutDashboard } from "lucide-react";
import { pageContext } from "@/platform/actions/page";
import { withTenant } from "@/platform/db/tenant";
import { appDb } from "@/platform/db/client";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";

export default async function DashboardPage() {
  const ctx = await pageContext("/");
  const t = await getTranslations("dashboard");
  const format = await getFormatter();
  const [user, tenant] = await Promise.all([
    appDb.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } }),
    withTenant(ctx, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } })),
  ]);
  return (
    <>
      <PageHeader
        title={t("title")}
        description={`${t("welcome", { name: user.name })} — ${tenant.name}`}
        actions={tenant.status === "TRIAL" && tenant.trialEndsAt ? (
          <Badge tone="info">{t("trial", { date: format.dateTime(tenant.trialEndsAt, { dateStyle: "long" }) })}</Badge>
        ) : null}
      />
      <EmptyState icon={<LayoutDashboard className="h-8 w-8" />} title={t("empty")} />
    </>
  );
}
