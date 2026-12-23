import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import type { Locale } from "@/platform/i18n/config";
import { listAccountsSpec } from "@/modules/accounting/ledger";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

const CLASSES = ["1", "2", "3", "4", "5", "6", "7"] as const;

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ q?: string; cls?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/accounting/accounts");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const q = sp.q?.trim().slice(0, 80) || undefined;
  const cls = CLASSES.find((c) => c === sp.cls);
  const rows = await loadForPage(listAccountsSpec, { q, cls }, ctx);
  return (
    <>
      <PageHeader title={t("accountsTitle")} description={t("accountsDescription")} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-medium">{t("search")}<Input name="q" defaultValue={q} className="w-64" /></label>
        <label className="grid gap-1 text-sm font-medium">{t("accountClass")}
          <Select name="cls" defaultValue={cls ?? ""}>
            <option value="">{t("allClasses")}</option>
            {CLASSES.map((c) => <option key={c} value={c}>{c} — {t(`class_${c}`)}</option>)}
          </Select>
        </label>
        <Button type="submit" variant="secondary">{t("filter")}</Button>
      </form>
      {rows.length === 0 ? <EmptyState title={t("accountsEmpty")} description={t("accountsEmptyText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th className="w-28">{t("account")}</Th><Th>{t("accountLabel")}</Th><Th /></Tr></thead>
            <tbody>
              {rows.map((a) => (
                <Tr key={a.code}>
                  <Td className={cn("font-mono", a.code.length <= 3 && "font-semibold")} dir="ltr" style={{ paddingInlineStart: `${Math.max(0, a.code.length - 2) * 0.75 + 1}rem` }}>{a.code}</Td>
                  <Td className={cn(a.code.length <= 3 && "font-semibold")}>{a.label[locale] ?? a.label.fr}</Td>
                  <Td className="text-end">{a.postable ? <Link href={`/accounting/ledger?account=${a.code}`} className="text-sm text-accent hover:underline">{t("seeLedger")}</Link> : null}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted">{t("accountsSource")}</p>
    </>
  );
}
