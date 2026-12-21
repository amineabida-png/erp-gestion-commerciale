import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getInvoiceSpec } from "@/modules/billing/specs";
import { InvoiceDocument } from "@/components/billing/invoice-document";
import { PrintButton } from "@/components/billing/print-button";
import type { Locale } from "@/platform/i18n/config";

export default async function SubscriptionInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await pageContext(`/settings/subscription/invoices/${id}`);
  const t = await getTranslations("invoiceDoc");
  const invoice = await loadForPage(getInvoiceSpec, { id }, ctx);
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href="/settings/subscription" className="text-sm text-accent hover:underline">← {t("back")}</Link>
        <PrintButton label={t("print")} />
      </div>
      <InvoiceDocument invoice={invoice} locale={(await getLocale()) as Locale} />
    </>
  );
}
