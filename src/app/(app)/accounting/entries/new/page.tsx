import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import type { Locale } from "@/platform/i18n/config";
import { casablancaToday } from "@/platform/fiscal/rates";
import { listAccountsSpec, listThirdPartiesSpec } from "@/modules/accounting/ledger";
import { MANUAL_JOURNALS } from "@/modules/accounting/manual";
import { PageHeader } from "@/components/ui/page-header";
import { ManualEntryForm } from "./manual-entry-form";

export default async function NewEntryPage() {
  const ctx = await pageContext("/accounting/entries/new");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const accounts = (await loadForPage(listAccountsSpec, {}, ctx)).filter((a) => a.postable);
  if (!ctx.permissions.has("accounting.entries.create")) notFound();
  const thirds = await loadForPage(listThirdPartiesSpec, {}, ctx);
  return (
    <>
      <PageHeader title={t("newEntryTitle")} description={t("newEntryDescription")} />
      <ManualEntryForm
        journals={MANUAL_JOURNALS}
        today={casablancaToday().toISOString().slice(0, 10)}
        accounts={accounts.map((a) => ({ code: a.code, label: a.label[locale] ?? a.label.fr }))}
        customers={thirds.customers}
        suppliers={thirds.suppliers}
      />
    </>
  );
}
