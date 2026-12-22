import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getInvoiceForAdmin } from "@/platform/admin/billing/queries";
import { InvoiceDocument } from "@/components/billing/invoice-document";
import { PrintButton } from "@/components/billing/print-button";
import type { Locale } from "@/platform/i18n/config";

export default async function AdminInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const invoice = await getInvoiceForAdmin(id);
  if (!invoice) notFound();
  const t = await getTranslations("invoiceDoc");
  return (
    <>
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href="/admin/billing" className="text-sm text-accent hover:underline">← {t("backAdmin")}</Link>
        <PrintButton label={t("print")} />
      </div>
      <InvoiceDocument invoice={invoice} locale={(await getLocale()) as Locale} />
    </>
  );
}
