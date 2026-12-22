import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { listPlans } from "@/platform/admin/plans";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { PlanDialog } from "./plan-form";

export default async function PlansPage() {
  await requirePlatformAdmin();
  const t = await getTranslations("plans");
  const locale = (await getLocale()) as Locale;
  const plans = await listPlans();
  const limit = (v: number | null) => (v === null ? t("unlimited") : String(v));
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={<PlanDialog mode="create" />} />
      <Card className="overflow-x-auto">
        <Table>
          <thead>
            <Tr><Th>{t("code")}</Th><Th>{t("name")}</Th><Th className="text-end">{t("price")}</Th><Th>{t("limits")}</Th><Th>{t("modules")}</Th><Th className="text-end">{t("tenants")}</Th><Th>{t("status")}</Th><Th /></Tr>
          </thead>
          <tbody>
            {plans.map((p) => {
              const name = p.name as Record<string, string>;
              return (
                <Tr key={p.id}>
                  <Td dir="ltr" className="font-mono">{p.code}</Td>
                  <Td>{name[locale] ?? name.fr}</Td>
                  <Td className="text-end tabular-nums">{formatMoney(p.priceMad.toString(), locale)}<span className="block text-xs text-muted">{t(`period_${p.period}`)}{p.maxSubscriptions !== null ? ` · ${t("seats", { max: p.maxSubscriptions })}` : ""}</span></Td>
                  <Td className="text-sm">{t("limitsValue", { users: limit(p.limits.maxUsers), branches: limit(p.limits.maxBranches), warehouses: limit(p.limits.maxWarehouses) })}</Td>
                  <Td className="text-sm">{p.modules.length}</Td>
                  <Td className="text-end tabular-nums">{p.tenantCount}</Td>
                  <Td><Badge tone={p.active ? "success" : "neutral"}>{p.active ? t("active") : t("inactive")}</Badge></Td>
                  <Td className="text-end">
                    <PlanDialog mode="edit" plan={{ code: p.code, name, price: p.priceMad.toFixed(2), period: p.period, maxSubscriptions: p.maxSubscriptions, limits: p.limits, modules: p.modules, active: p.active }} />
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
