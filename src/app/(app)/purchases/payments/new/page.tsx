import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { isModuleEnabled } from "@/platform/tenancy/modules";
import { withTenant } from "@/platform/db/tenant";
import { paymentSessionsSpec, paymentSuppliersSpec, listSupplierOpenInvoicesSpec } from "@/modules/purchases/payments/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { SupplierPaymentForm } from "./supplier-payment-form";

export default async function NewSupplierPaymentPage({ searchParams }: { searchParams: Promise<{ supplierId?: string; invoiceId?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/purchases/payments/new");
  const t = await getTranslations("supplierPayments");
  const tp = await getTranslations("payments");
  const suppliers = await loadForPage(paymentSuppliersSpec, {}, ctx);
  const supplierId = suppliers.find((s) => s.id === sp.supplierId)?.id;
  const invoices = supplierId ? await loadForPage(listSupplierOpenInvoicesSpec, { supplierId }, ctx) : [];
  const cashEnabled = await withTenant(ctx, (tx) => isModuleEnabled(tx, "cash"));
  const sessions = supplierId && cashEnabled ? await loadForPage(paymentSessionsSpec, {}, ctx) : [];
  return (
    <>
      <PageHeader title={t("new")} description={t("newDescription")} />
      <p className="mb-4 text-sm"><Link href="/purchases/payments" className="text-accent hover:underline">{tp("backToList")}</Link></p>
      <Card className="mb-4">
        <CardBody>
          {suppliers.length === 0 ? <p className="text-sm text-muted">{t("noSupplierOwed")}</p> : (
            <form className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-sm font-medium">
                {t("supplier")}
                <Select name="supplierId" defaultValue={supplierId ?? ""} className="min-w-64" required>
                  <option value="" disabled>{t("chooseSupplier")}</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </Select>
              </label>
              <Button type="submit" variant="secondary">{tp("showInvoices")}</Button>
            </form>
          )}
        </CardBody>
      </Card>
      {supplierId ? (
        <SupplierPaymentForm
          key={supplierId} supplierId={supplierId} preselected={sp.invoiceId ?? null} cashEnabled={cashEnabled}
          invoices={invoices.map((i) => ({ id: i.id, number: i.number, supplierReference: i.supplierReference, totalTtc: i.totalTtc, remaining: i.remaining }))}
          sessions={sessions}
          today={casablancaToday().toISOString().slice(0, 10)}
        />
      ) : null}
    </>
  );
}
