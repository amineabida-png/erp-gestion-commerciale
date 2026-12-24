import { notFound } from "next/navigation";
import { listCustomerCategoriesSpec } from "@/modules/pricing/specs";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getCustomerSpec, listSalesRepOptionsSpec } from "@/modules/crm/customers/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { CustomerForm } from "../../customer-form";
import { customerTermCeilingSpec } from "@/modules/payment-terms/settings";

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/customers/${id}/edit`);
  if (!ctx.permissions.has("crm.customers.update")) notFound();
  const t = await getTranslations("customers");
  const customer = await loadForPage(getCustomerSpec, { id }, ctx);
  if (!customer.active) notFound();
  const salesReps = await loadForPage(listSalesRepOptionsSpec, {}, ctx);
  const { maxDays } = await loadForPage(customerTermCeilingSpec, {}, ctx);
  const categories = ctx.permissions.has("catalog.prices.update") ? (await loadForPage(listCustomerCategoriesSpec, {}, ctx)).map((c) => ({ id: c.id, name: c.name })) : null;
  return (
    <>
      <PageHeader title={`${t("editTitle")} — ${customer.name}`} />
      <Card><CardBody><CustomerForm mode="edit" customer={customer} salesReps={salesReps} categories={categories} maxTermDays={maxDays} /></CardBody></Card>
    </>
  );
}
