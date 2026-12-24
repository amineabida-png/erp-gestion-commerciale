import { getTranslations } from "next-intl/server";
import { pageContext } from "@/platform/actions/page";
import { withTenant } from "@/platform/db/tenant";
import { IMPORT_TARGETS, IMPORT_TYPES } from "@/modules/imports/columns";
import { MAX_ROWS } from "@/modules/imports/specs";
import { PageHeader } from "@/components/ui/page-header";
import { ImportForm } from "./import-form";

export default async function ImportsPage() {
  const ctx = await pageContext("/imports");
  const t = await getTranslations("imports");
  const enabled = new Set((await withTenant(ctx, (tx) => tx.tenantModule.findMany({ where: { enabled: true }, select: { moduleKey: true } }))).map((m) => m.moduleKey));
  const types = IMPORT_TYPES.filter((x) => ctx.permissions.has(IMPORT_TARGETS[x].permission) && enabled.has(IMPORT_TARGETS[x].module));
  const columns = Object.fromEntries(types.map((x) => [x, IMPORT_TARGETS[x].columns.filter((c) => c.field !== "purchasePriceHt" || ctx.permissions.has("catalog.costs.view")).map((c) => ({ field: c.field, header: c.header, required: !!c.required }))]));
  return (
    <>
      <PageHeader title={t("title")} description={t("description", { max: MAX_ROWS })} />
      {types.length === 0 ? <p className="text-sm text-muted">{t("noType")}</p> : <ImportForm types={types} columns={columns} />}
    </>
  );
}
