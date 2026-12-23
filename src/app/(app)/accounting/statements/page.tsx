import { Fragment } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { casablancaToday } from "@/platform/fiscal/rates";
import { getBalanceSheetSpec, getIncomeStatementSpec, listStatementYearsSpec, type BsMass } from "@/modules/accounting/statements";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Select } from "@/components/ui/form-field";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PrintButton } from "@/components/ui/print-button";
import { cn } from "@/lib/cn";

export default async function StatementsPage({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/accounting/statements");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const years = await loadForPage(listStatementYearsSpec, {}, ctx);
  const today = casablancaToday();
  const fy = years.find((y) => y.id === sp.fy) ?? years.find((y) => y.startDate <= today && y.endDate >= today) ?? years[0];
  if (!fy) return <PageHeader title={t("statementsTitle")} description={t("statementsNoYear")} />;
  const bs = await loadForPage(getBalanceSheetSpec, { fiscalYearId: fy.id }, ctx);
  const cpc = await loadForPage(getIncomeStatementSpec, { fiscalYearId: fy.id }, ctx);
  const m = (v: string | undefined) => (v && Number(v) ? formatMoney(v, locale) : "");
  // Poste absent de la liste des comptes : seul son code est affiché (déjà en tête de ligne).
  const lab = (l: Record<string, string> | null, code: string) => (l ? l[locale] ?? l.fr : code === "24/25" ? t("rubric_24_25") : "");
  const hasPrev = !!bs.previous;

  const side = (title: string, masses: BsMass[], kind: "actif" | "passif", total: string, prevTotal?: string) => (
    <Card className="overflow-x-auto break-inside-avoid">
      <Table>
        <thead>
          <Tr>
            <Th>{title}</Th>
            {kind === "actif" ? <><Th className="text-end">{t("gross")}</Th><Th className="text-end">{t("depreciation")}</Th></> : null}
            <Th className="text-end">{kind === "actif" ? t("net") : t("fiscalYearShort", { code: fy.code })}</Th>
            {hasPrev ? <Th className="text-end">{t("fiscalYearShort", { code: bs.previous!.code })}</Th> : null}
          </Tr>
        </thead>
        <tbody>
          {masses.map((ms) => (
            <Fragment key={ms.key}>
              <Tr key={`${kind}-${ms.key}`}><Td colSpan={kind === "actif" ? 4 + (hasPrev ? 1 : 0) : 2 + (hasPrev ? 1 : 0)} className="bg-surface-2 font-semibold">{t(`${kind}_${ms.key}`)}</Td></Tr>
              {ms.lines.filter((l) => Number(l.brut) || Number(l.amort) || (hasPrev && Number(bs.previous![kind][l.code]))).map((l) => (
                <Fragment key={l.code}>
                  <Tr key={`${kind}-${l.code}`}>
                    <Td className="font-medium"><span className="font-mono" dir="ltr">{l.code}</span>{" "}{lab(l.label, l.code)}</Td>
                    {kind === "actif" ? <><Td className="text-end tabular-nums" dir="ltr">{m(l.brut)}</Td><Td className="text-end tabular-nums" dir="ltr">{m(l.amort)}</Td></> : null}
                    <Td className="text-end font-medium tabular-nums" dir="ltr">{m(l.net)}</Td>
                    {hasPrev ? <Td className="text-end tabular-nums" dir="ltr">{m(bs.previous![kind][l.code])}</Td> : null}
                  </Tr>
                  {l.postes.map((p) => (
                    <Tr key={`${kind}-${l.code}-${p.code}`}>
                      <Td className="ps-8 text-sm text-muted"><span className="font-mono" dir="ltr">{p.code}</span>{" "}{lab(p.label, p.code)}</Td>
                      {kind === "actif" ? <><Td className="text-end text-sm tabular-nums" dir="ltr">{m(p.brut)}</Td><Td className="text-end text-sm tabular-nums" dir="ltr">{m(p.amort)}</Td></> : null}
                      <Td className="text-end text-sm tabular-nums" dir="ltr">{m(p.net)}</Td>
                      {hasPrev ? <Td className="text-end text-sm tabular-nums" dir="ltr">{m(bs.previous![kind][`${l.code}:${p.code}`])}</Td> : null}
                    </Tr>
                  ))}
                </Fragment>
              ))}
              <Tr key={`${kind}-${ms.key}-total`}>
                <Td className="font-semibold">{t(`total_${kind}_${ms.key}`)}</Td>
                {kind === "actif" ? <><Td className="text-end font-semibold tabular-nums" dir="ltr">{m(ms.brut)}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{m(ms.amort)}</Td></> : null}
                <Td className="text-end font-semibold tabular-nums" dir="ltr">{m(ms.net)}</Td>
                {hasPrev ? <Td /> : null}
              </Tr>
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <Tr>
            <Td className="font-bold">{t(`total_${kind}`)}</Td>
            {kind === "actif" ? <><Td /><Td /></> : null}
            <Td className="text-end font-bold tabular-nums" dir="ltr">{formatMoney(total, locale)}</Td>
            {hasPrev ? <Td className="text-end font-bold tabular-nums" dir="ltr">{prevTotal ? formatMoney(prevTotal, locale) : ""}</Td> : null}
          </Tr>
        </tfoot>
      </Table>
    </Card>
  );

  return (
    <>
      <PageHeader title={t("statementsTitle")} description={t("statementsDescription")} actions={<PrintButton label={t("print")} />} />
      <form className="mb-4 flex flex-wrap items-end gap-2 print:hidden">
        <label className="grid gap-1 text-sm font-medium">{t("fiscalYear")}
          <Select name="fy" defaultValue={fy.id}>{years.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}</Select>
        </label>
        <Button type="submit" variant="secondary">{t("show")}</Button>
      </form>
      <p role="note" className="mb-4 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">{t("expertNotice")}</p>
      <p className="mb-4 text-sm">
        {t("statementsPeriod", { code: fy.code, from: formatDate(fy.startDate, locale, "UTC"), to: formatDate(fy.endDate, locale, "UTC") })}{" "}
        {fy.status === "CLOSED" ? <Badge>{t("closedYear")}</Badge> : <Badge tone="info">{t("openYear")}</Badge>}
      </p>
      <h2 className="mb-2 text-lg font-semibold">{t("balanceSheet")}</h2>
      {bs.totalActif !== bs.totalPassif ? <p role="alert" className="mb-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{t("balanceSheetUnbalanced")}</p> : null}
      <div className="mb-8 grid gap-4 xl:grid-cols-2">
        {side(t("actif"), bs.actif, "actif", bs.totalActif, bs.previous?.totalActif)}
        {side(t("passif"), bs.passif, "passif", bs.totalPassif, bs.previous?.totalPassif)}
      </div>
      <h2 className="mb-2 text-lg font-semibold">{t("incomeStatement")}</h2>
      <Card className="overflow-x-auto">
        <Table>
          <thead><Tr><Th /><Th>{t("cpcHeading")}</Th><Th className="text-end">{t("fiscalYearShort", { code: fy.code })}</Th>{cpc.previousCode ? <Th className="text-end">{t("fiscalYearShort", { code: cpc.previousCode })}</Th> : null}</Tr></thead>
          <tbody>
            {cpc.rows.map((r) => (
              <Fragment key={r.key}>
                <Tr key={r.key}>
                  <Td className="w-14 font-mono" dir="ltr">{r.key}</Td>
                  <Td className={cn(r.total ? "font-semibold" : "font-medium")}>{t(`cpc_${r.key}`)}</Td>
                  <Td className={cn("text-end tabular-nums", r.total && "font-semibold")} dir="ltr">{formatMoney(r.amount, locale)}</Td>
                  {cpc.previousCode ? <Td className="text-end tabular-nums" dir="ltr">{r.previous ? formatMoney(r.previous, locale) : ""}</Td> : null}
                </Tr>
                {r.postes.map((p) => (
                  <Tr key={`${r.key}-${p.code}`}>
                    <Td />
                    <Td className="ps-8 text-sm text-muted"><span className="font-mono" dir="ltr">{p.code}</span>{" "}{lab(p.label, p.code)}</Td>
                    <Td className="text-end text-sm tabular-nums" dir="ltr">{m(p.amount)}</Td>
                    {cpc.previousCode ? <Td className="text-end text-sm tabular-nums" dir="ltr">{m(p.previous ?? undefined)}</Td> : null}
                  </Tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </Table>
      </Card>
      <p className="mt-3 text-xs text-muted">{t("statementsHelp")}</p>
    </>
  );
}
