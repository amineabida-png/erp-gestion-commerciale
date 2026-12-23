import { getLocale, getTranslations } from "next-intl/server";
import { Link2 } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { LETTERING_ACCOUNTS, listLetterableLinesSpec } from "@/modules/accounting/lettering";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AutoLetterButton, LetteringTable } from "./lettering-table";

const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

export default async function LetteringPage({ searchParams }: { searchParams: Promise<{ account?: string; third?: string; status?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/accounting/lettering");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const account = LETTERING_ACCOUNTS.find((a) => a === sp.account) ?? "3421";
  const status = sp.status === "all" ? "all" : "open";
  const third = uuid(sp.third);
  const data = await loadForPage(listLetterableLinesSpec, { account, thirdId: third, status }, ctx);
  const canEdit = ctx.permissions.has("accounting.lettering.update");
  return (
    <>
      <PageHeader title={t("letteringTitle")} description={t("letteringDescription")} actions={canEdit ? <AutoLetterButton account={account} /> : null} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-medium">{t("account")}
          <Select name="account" defaultValue={account}>
            {LETTERING_ACCOUNTS.map((a) => <option key={a} value={a}>{a} — {t(`lettering_${a}`)}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-sm font-medium">{t("thirdParty")}
          <Select name="third" defaultValue={third ?? ""} className="min-w-48">
            <option value="">{t("allThirdParties")}</option>
            {data.thirds.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-sm font-medium">{t("letteringStatus")}
          <Select name="status" defaultValue={status}>
            <option value="open">{t("letteringOpen")}</option>
            <option value="all">{t("letteringAll")}</option>
          </Select>
        </label>
        <Button type="submit" variant="secondary">{t("filter")}</Button>
      </form>
      {data.thirds.length > 0 && !third ? (
        <Card className="mb-4 overflow-x-auto p-4 text-sm">
          <p className="mb-2 font-medium">{t("openBalances")}</p>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {data.thirds.map((p) => (
              <li key={p.id} className="flex justify-between gap-2">
                <a className="text-accent hover:underline" href={`/accounting/lettering?account=${account}&third=${p.id}`}>{p.name}</a>
                <span className="tabular-nums" dir="ltr">{formatMoney(p.balance, locale)} · {p.open}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {data.lines.length === 0 ? <EmptyState icon={<Link2 className="h-8 w-8" />} title={t("letteringEmpty")} description={t("letteringEmptyText")} /> : (
        <LetteringTable
          canEdit={canEdit}
          lines={data.lines.map((l) => ({ ...l, date: l.date.toISOString().slice(0, 10), debitLabel: Number(l.debit) ? formatMoney(l.debit, locale) : "", creditLabel: Number(l.credit) ? formatMoney(l.credit, locale) : "" }))}
        />
      )}
      <p className="mt-3 text-xs text-muted">{t("letteringHelp")}</p>
    </>
  );
}
