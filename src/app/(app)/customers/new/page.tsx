import { notFound } from "next/navigation";
import { listCustomerCategoriesSpec } from "@/modules/pricing/specs";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listSalesRepOptionsSpec } from "@/modules/crm/customers/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { CustomerForm } from "../customer-form";

export default async function NewCustomerPage() {
  const ctx = await pageContext("/customers/new");
  if (!ctx.permissions.has("crm.customers.create")) notFound();
  const t = await getTranslations("customers");
  const salesReps = await loadForPage(listSalesRepOptionsSpec, {}, ctx);
  const categories = ctx.permissions.has("catalog.prices.update") ? (await loadForPage(listCustomerCategoriesSpec, {}, ctx)).map((c) => ({ id: c.id, name: c.name })) : null;
  return (
    <>
      <PageHeader title={t("new")} />
      <Card><CardBody><CustomerForm mode="create" salesReps={salesReps} categories={categories} /></CardBody></Card>
    </>
  );
}
