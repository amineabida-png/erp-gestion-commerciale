import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { supplierTermCeilingSpec } from "@/modules/payment-terms/settings";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { SupplierForm } from "../supplier-form";

export default async function NewSupplierPage() {
  const ctx = await pageContext("/purchases/suppliers/new");
  if (!ctx.permissions.has("purchases.suppliers.create")) notFound();
  const t = await getTranslations("suppliers");
  const { maxDays } = await loadForPage(supplierTermCeilingSpec, {}, ctx);
  return (
    <>
      <PageHeader title={t("new")} description={t("codeHelp")} />
      <Card><CardBody><SupplierForm maxTermDays={maxDays} /></CardBody></Card>
    </>
  );
}
