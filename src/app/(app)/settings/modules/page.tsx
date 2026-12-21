import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listModulesSpec } from "@/modules/settings/modules/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ModuleToggle } from "./module-toggle";

export default async function ModulesPage() {
  const ctx = await pageContext();
  const t = await getTranslations("modules");
  const rows = await loadForPage(listModulesSpec, {}, ctx);
  const canEdit = ctx.permissions.has("settings.modules.update");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((m) => (
          <Card key={m.key} className="flex items-center justify-between gap-4 p-4" data-testid={`module-${m.key}`}>
            <div>
              <p className="font-medium">{t(`names.${m.key}`)}</p>
              <div className="mt-1">
                {!m.implemented ? <Badge tone="info">{t("comingSoon")}</Badge> : !m.inPlan ? <Badge>{t("notInPlan")}</Badge> : m.enabled ? <Badge tone="success">{t("enabled")}</Badge> : <Badge>{t("disabled")}</Badge>}
              </div>
            </div>
            {m.implemented && m.inPlan ? <ModuleToggle moduleKey={m.key} enabled={m.enabled} disabled={!canEdit} label={t("toggle", { name: t(`names.${m.key}`) })} /> : null}
          </Card>
        ))}
      </div>
    </>
  );
}
