import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { TransferForm } from "../transfer-form";
import { transferFormData } from "../load";

export default async function NewTransferPage() {
  const ctx = await pageContext("/inventory/transfers/new");
  if (!ctx.permissions.has("inventory.transfers.create")) notFound();
  const t = await getTranslations("inventory");
  const { settings, products, lots } = await transferFormData(ctx);
  if (!settings.warehouseId || settings.warehouses.length < 2) notFound();
  return (
    <>
      <PageHeader title={t("newTransfer")} description={t("transferHelp")} />
      <Card><CardBody>
        <TransferForm products={products} warehouses={settings.warehouses} lots={lots} mainId={settings.warehouseId} today={casablancaToday().toISOString().slice(0, 10)} />
      </CardBody></Card>
    </>
  );
}
