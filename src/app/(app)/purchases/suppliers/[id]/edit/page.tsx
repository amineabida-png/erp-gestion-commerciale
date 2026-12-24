import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { SupplierForm } from "../../supplier-form";
import { supplierTermCeilingSpec } from "@/modules/payment-terms/settings";

export default async function EditSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/purchases/suppliers/${id}/edit`);
  if (!ctx.permissions.has("purchases.suppliers.update")) notFound();
  const t = await getTranslations("suppliers");
  const supplier = await loadForPage(getSupplierSpec, { id }, ctx);
  if (!supplier.active) notFound();
  const { maxDays } = await loadForPage(supplierTermCeilingSpec, {}, ctx);
  return (
    <>
      <PageHeader title={`${t("editTitle")} — ${supplier.name}`} />
      <Card><CardBody><SupplierForm supplier={supplier} maxTermDays={maxDays} /></CardBody></Card>
    </>
  );
}
