import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getBankStatementSpec } from "@/modules/accounting/bank";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { AutoMatchButton, MatchLine, UnmatchLine } from "../bank-forms";

export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext("/accounting/bank");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const s = await loadForPage(getBankStatementSpec, { id }, ctx);
  const canEdit = ctx.permissions.has("accounting.bank.update");
  const money = (v: string) => formatMoney(v, locale);
  const r = s.reconciliation;
  return (
    <>
      <PageHeader
        title={t("statementTitle", { file: s.fileName })}
        description={t("statementPeriod", { from: formatDate(s.startDate, locale, "UTC"), to: formatDate(s.endDate, locale, "UTC") })}
        actions={canEdit && s.lines.some((l) => !l.match) ? <AutoMatchButton id={s.id} /> : null}
      />
      <Card className="mb-4 p-4">
        <p className="mb-2 font-medium">{t("reconciliationTitle", { date: formatDate(s.endDate, locale, "UTC") })}</p>
        <dl className="grid max-w-xl grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
          <dt>{t("bookBalance")}</dt><dd className="text-end tabular-nums" dir="ltr">{money(r.bookBalance)}</dd>
          <dt>{t("bookNotOnStatement")}</dt><dd className="text-end tabular-nums" dir="ltr">{money((-Number(r.bookNotOnStatement)).toFixed(2))}</dd>
          <dt>{t("statementNotInBook")}</dt><dd className="text-end tabular-nums" dir="ltr">{money(r.statementNotInBook)}</dd>
          <dt className="font-semibold">{t("computedBankBalance")}</dt><dd className="text-end font-semibold tabular-nums" dir="ltr">{money(r.computedBankBalance)}</dd>
          {s.endBalance !== null ? <><dt>{t("statementEndBalance")}</dt><dd className="text-end tabular-nums" dir="ltr">{money(s.endBalance)}</dd></> : null}
          {r.difference !== null ? <><dt className="font-semibold">{t("difference")}</dt><dd className="text-end" dir="ltr">{Number(r.difference) === 0 ? <Badge tone="success">{money("0")}</Badge> : <Badge tone="danger">{money(r.difference)}</Badge>}</dd></> : null}
        </dl>
      </Card>
      <Card className="overflow-x-auto">
        <Table>
          <thead><Tr><Th>{t("date")}</Th><Th>{t("lineLabel")}</Th><Th>{t("reference")}</Th><Th className="text-end">{t("amount")}</Th><Th>{t("bookEntry")}</Th></Tr></thead>
          <tbody>
            {s.lines.map((l) => {
              const candidates = s.unmatchedBook.filter((b) => b.amount === l.amount).map((b) => ({ id: b.id, label: `${b.date.toISOString().slice(0, 10)} · ${b.number} · ${b.label}` }));
              return (
                <Tr key={l.id}>
                  <Td dir="ltr" className="whitespace-nowrap">{formatDate(l.date, locale, "UTC")}</Td>
                  <Td>{l.label}</Td>
                  <Td dir="ltr">{l.reference ?? ""}</Td>
                  <Td className={`text-end tabular-nums ${Number(l.amount) < 0 ? "text-danger" : ""}`} dir="ltr">{money(l.amount)}</Td>
                  <Td>
                    {l.match ? (
                      <span className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="success">{t("matchedBadge")}</Badge><span className="font-mono" dir="ltr">{l.match.number}</span>{canEdit ? <UnmatchLine bankLineId={l.id} /> : null}</span>
                    ) : canEdit ? <MatchLine bankLineId={l.id} candidates={candidates} /> : <Badge tone="warning">{t("notMatched")}</Badge>}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      <p className="mt-3 text-xs text-muted">{t("reconciliationHelp")}</p>
    </>
  );
}
