import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { isModuleEnabled } from "@/platform/tenancy/modules";
import { withTenant } from "@/platform/db/tenant";
import { openInvoicesSpec, paymentCustomersSpec } from "@/modules/sales/payments/specs";
import { openSessionsSpec } from "@/modules/cash/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { PaymentForm } from "./payment-form";

export default async function NewPaymentPage({ searchParams }: { searchParams: Promise<{ customerId?: string; invoiceId?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/sales/payments/new");
  const t = await getTranslations("payments");
  const customers = await loadForPage(paymentCustomersSpec, {}, ctx);
  const customerId = customers.find((c) => c.id === sp.customerId)?.id;
  const data = customerId ? await loadForPage(openInvoicesSpec, { customerId }, ctx) : null;
  const cashEnabled = await withTenant(ctx, (tx) => isModuleEnabled(tx, "cash"));
  const sessions = customerId && cashEnabled ? await loadForPage(openSessionsSpec, {}, ctx) : [];
  return (
    <>
      <PageHeader title={t("new")} description={t("newDescription")} />
      <p className="mb-4 text-sm"><Link href="/sales/payments" className="text-accent hover:underline">{t("backToList")}</Link></p>
      <Card className="mb-4">
        <CardBody>
          {customers.length === 0 ? <p className="text-sm text-muted">{t("noCustomerOwing")}</p> : (
            <form className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-sm font-medium">
                {t("customer")}
                <Select name="customerId" defaultValue={customerId ?? ""} className="min-w-64" required>
                  <option value="" disabled>{t("chooseCustomer")}</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                </Select>
              </label>
              <Button type="submit" variant="secondary">{t("showInvoices")}</Button>
            </form>
          )}
        </CardBody>
      </Card>
      {customerId && data ? (
        <PaymentForm
          key={customerId}
          customerId={customerId} customerKind={data.customer.kind} invoices={data.invoices} preselected={sp.invoiceId ?? null}
          stamp={data.stampExempt ? null : data.stamp} stampExempt={data.stampExempt} cashLimit={data.cashLimit}
          sessions={sessions} cashEnabled={cashEnabled} today={casablancaToday().toISOString().slice(0, 10)}
        />
      ) : null}
    </>
  );
}
