import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { BookText } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getGeneralLedgerSpec, LEDGER_MAX_LINES, listAccountsSpec, listThirdPartiesSpec } from "@/modules/accounting/ledger";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { isoOrUndefined } from "../period-filter";

const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ account?: string; from?: string; to?: string; third?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/accounting/ledger");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const from = isoOrUndefined(sp.from), to = isoOrUndefined(sp.to);
  const account = sp.account && /^\d{2,6}$/.test(sp.account.trim()) ? sp.account.trim() : undefined;
  const accounts = await loadForPage(listAccountsSpec, {}, ctx);
  const thirds = await loadForPage(listThirdPartiesSpec, {}, ctx);
  const isCustomer = account?.startsWith("342"), isSupplier = account?.startsWith("441");
  const third = uuid(sp.third);
  const l = account ? await loadForPage(getGeneralLedgerSpec, { account, from, to, customerId: isCustomer ? third : undefined, supplierId: isSupplier ? third : undefined }, ctx) : null;
  const m = (v: string) => (Number(v) ? formatMoney(v, locale) : "");
  const parties = isCustomer ? thirds.customers : isSupplier ? thirds.suppliers : null;
  return (
    <>
      <PageHeader title={t("ledgerTitle")} description={t("ledgerDescription")} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-medium">{t("account")}
          <Input name="account" list="ledger-accounts" defaultValue={account} dir="ltr" inputMode="numeric" required className="w-40" />
        </label>
        <datalist id="ledger-accounts">{accounts.map((a) => <option key={a.code} value={a.code}>{a.label[locale] ?? a.label.fr}</option>)}</datalist>
        {parties ? (
          <label className="grid gap-1 text-sm font-medium">{t("thirdParty")}
            <Select name="third" defaultValue={third ?? ""} className="min-w-48">
              <option value="">{t("allThirdParties")}</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
            </Select>
          </label>
        ) : null}
        <label className="grid gap-1 text-sm font-medium">{t("from")}<Input type="date" name="from" defaultValue={from} dir="ltr" /></label>
        <label className="grid gap-1 text-sm font-medium">{t("to")}<Input type="date" name="to" defaultValue={to} dir="ltr" /></label>
        <Button type="submit" variant="secondary">{t("show")}</Button>
      </form>
      {!l ? <EmptyState icon={<BookText className="h-8 w-8" />} title={t("ledgerPickTitle")} description={t("ledgerPickText")} /> : (
        <Card className="overflow-x-auto">
          <div className="border-b border-border px-4 py-2 text-sm font-medium">
            <span className="font-mono" dir="ltr">{account}</span> — {l.account ? (l.account.label[locale] ?? l.account.label.fr) : t("accountPrefix")}
          </div>
          <Table>
            <thead><Tr><Th>{t("date")}</Th><Th>{t("piece")}</Th><Th>{t("lineLabel")}</Th><Th>{t("thirdParty")}</Th><Th>{t("letteringCode")}</Th><Th className="text-end">{t("debit")}</Th><Th className="text-end">{t("credit")}</Th><Th className="text-end">{t("runningBalance")}</Th></Tr></thead>
            <tbody>
              {from ? <Tr><Td colSpan={7} className="text-muted">{t("openingBalance")}</Td><Td className="text-end tabular-nums" dir="ltr">{formatMoney(l.opening, locale)}</Td></Tr> : null}
              {l.lines.map((x) => (
                <Tr key={x.id}>
                  <Td dir="ltr" className="whitespace-nowrap">{formatDate(x.date, locale, "UTC")}</Td>
                  <Td className="font-mono whitespace-nowrap" dir="ltr"><Link href={`/accounting?journal=${x.journal}&from=${x.date.toISOString().slice(0, 10)}&to=${x.date.toISOString().slice(0, 10)}`} className="text-accent hover:underline">{x.number}</Link></Td>
                  <Td>{x.label}</Td>
                  <Td>{x.third ?? ""}</Td>
                  <Td className="font-mono">{x.lettering ?? ""}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m(x.debit)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m(x.credit)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(x.balance, locale)}</Td>
                </Tr>
              ))}
            </tbody>
            <tfoot>
              <Tr><Td colSpan={5} className="font-semibold">{t("totals")}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(l.totalDebit, locale)}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(l.totalCredit, locale)}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(l.closing, locale)}</Td></Tr>
            </tfoot>
          </Table>
          {l.truncated ? <p className="px-4 py-2 text-sm text-warning">{t("ledgerTruncated", { count: LEDGER_MAX_LINES })}</p> : null}
        </Card>
      )}
    </>
  );
}
