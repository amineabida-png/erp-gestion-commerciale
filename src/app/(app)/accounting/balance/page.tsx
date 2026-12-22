import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getTrialBalanceSpec } from "@/modules/accounting/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { isoOrUndefined, PeriodFilter } from "../period-filter";

export default async function BalancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/accounting/balance");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const from = isoOrUndefined(sp.from), to = isoOrUndefined(sp.to);
  const b = await loadForPage(getTrialBalanceSpec, { from, to }, ctx);
  const m = (v: string) => (Number(v) ? formatMoney(v, locale) : "");
  return (
    <>
      <PageHeader title={t("balanceTitle")} description={t("balanceDescription")} />
      <p className="mb-4 text-sm"><Link href="/accounting" className="text-accent hover:underline">{t("backToJournal")}</Link></p>
      <PeriodFilter from={from} to={to} />
      {b.rows.length === 0 ? <EmptyState title={t("emptyTitle")} description={t("emptyText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead>
              <Tr><Th>{t("account")}</Th><Th>{t("accountLabel")}</Th><Th className="text-end">{t("movementDebit")}</Th><Th className="text-end">{t("movementCredit")}</Th><Th className="text-end">{t("balanceDebit")}</Th><Th className="text-end">{t("balanceCredit")}</Th></Tr>
            </thead>
            <tbody>
              {b.rows.map((r) => (
                <Tr key={r.code}>
                  <Td className="font-mono" dir="ltr">{r.code}</Td>
                  <Td>{r.label[locale] ?? r.label.fr}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m(r.debit)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m(r.credit)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m(r.balanceDebit)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m(r.balanceCredit)}</Td>
                </Tr>
              ))}
            </tbody>
            <tfoot>
              <Tr><Td colSpan={2} className="font-semibold">{t("totals")}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(b.totalDebit, locale)}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(b.totalCredit, locale)}</Td><Td /><Td /></Tr>
            </tfoot>
          </Table>
        </Card>
      )}
    </>
  );
}
