import { getTranslations } from "next-intl/server";
import { Tags } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listCategoriesSpec } from "@/modules/catalog/categories/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { CategoryDialog, CategoryStatusAction } from "./category-forms";

export default async function CategoriesPage() {
  const ctx = await pageContext("/products/categories");
  const t = await getTranslations("categories");
  const tc = await getTranslations("common");
  const rows = await loadForPage(listCategoriesSpec, {}, ctx);
  const canCreate = ctx.permissions.has("catalog.categories.create");
  const canUpdate = ctx.permissions.has("catalog.categories.update");
  const canArchive = ctx.permissions.has("catalog.categories.delete");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={canCreate ? <CategoryDialog /> : null} />
      {rows.length === 0 ? (
        <EmptyState icon={<Tags className="h-8 w-8" />} title={t("empty")} description={t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("code")}</Th><Th>{t("name")}</Th><Th>{tc("status")}</Th>{canUpdate || canArchive ? <Th className="text-end">{tc("actions")}</Th> : null}</Tr></thead>
            <tbody>
              {rows.map((c) => (
                <Tr key={c.id}>
                  <Td className="font-mono text-xs" dir="ltr">{c.code}</Td>
                  <Td className="font-medium">{c.name}</Td>
                  <Td>{c.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("archived")}</Badge>}</Td>
                  {canUpdate || canArchive ? (
                    <Td className="text-end">
                      <div className="inline-flex gap-2">
                        {canUpdate && c.active ? <CategoryDialog category={{ id: c.id, name: c.name }} /> : null}
                        {canArchive ? <CategoryStatusAction id={c.id} active={c.active} /> : null}
                      </div>
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
