import { getFormatter, getTranslations } from "next-intl/server";
import { getRequestContext } from "@/platform/auth/request-context";
import { withTenant } from "@/platform/db/tenant";
import { appDb } from "@/platform/db/client";
import { LogoutButton } from "@/components/auth/logout-button";

export default async function DashboardPage() {
  const ctx = await getRequestContext();
  const t = await getTranslations("dashboard");
  const format = await getFormatter();
  const [user, tenant] = await Promise.all([
    appDb.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } }),
    withTenant(ctx, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } })),
  ]);
  return (
    <main className="mx-auto max-w-5xl p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <LogoutButton />
      </div>
      <p className="mt-2 text-gray-700">{t("welcome", { name: user.name })} — {tenant.name}</p>
      {tenant.status === "TRIAL" && tenant.trialEndsAt ? (
        <p className="mt-1 text-sm text-gray-500">{t("trial", { date: format.dateTime(tenant.trialEndsAt, { dateStyle: "long" }) })}</p>
      ) : null}
      <p className="mt-8 rounded-lg border border-dashed border-gray-300 p-6 text-center text-gray-600">{t("empty")}</p>
    </main>
  );
}
