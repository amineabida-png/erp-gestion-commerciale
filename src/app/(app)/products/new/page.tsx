import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listVatOptionsSpec } from "@/modules/catalog/products/specs";
import { listCategoriesSpec } from "@/modules/catalog/categories/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { ProductForm } from "../product-form";
import { defaultProductKindSpec } from "@/modules/settings/company/activity";

export default async function NewProductPage() {
  const ctx = await pageContext("/products/new");
  if (!ctx.permissions.has("catalog.products.create")) notFound();
  const t = await getTranslations("products");
  const vatOptions = await loadForPage(listVatOptionsSpec, {}, ctx);
  const categories = ctx.permissions.has("catalog.categories.view")
    ? (await loadForPage(listCategoriesSpec, {}, ctx)).filter((c) => c.active).map((c) => ({ id: c.id, label: `${c.code} — ${c.name}` }))
    : [];
  const { kind } = await loadForPage(defaultProductKindSpec, {}, ctx);
  return (
    <>
      <PageHeader title={t("new")} />
      <Card><CardBody>
        <ProductForm mode="create" categories={categories} vatOptions={vatOptions} canSeeCost={ctx.permissions.has("catalog.costs.view")} defaultKind={kind} />
      </CardBody></Card>
    </>
  );
}
