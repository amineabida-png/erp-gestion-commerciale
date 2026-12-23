import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Download } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { casablancaToday } from "@/platform/fiscal/rates";
import { getVatReturnSpec, getVatSettingsSpec, listVatReturnsSpec, periodOf } from "@/modules/accounting/vat";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FileVatReturnButton, VatSettingsForm } from "./vat-forms";

export default async function VatPage({ searchParams }: { searchParams: Promise<{ year?: string; period?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/accounting/vat");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const settings = await loadForPage(getVatSettingsSpec, {}, ctx);
  const today = casablancaToday();
  // Par défaut : la dernière période terminée (celle qui se déclare ce mois-ci).
  const cur = periodOf(settings.regime, today);
  const last = cur.period > 1 ? { year: cur.year, period: cur.period - 1 } : { year: cur.year - 1, period: settings.regime === "MONTHLY" ? 12 : 4 };
  const max = settings.regime === "MONTHLY" ? 12 : 4;
  const year = Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : last.year;
  const period = Number(sp.period) >= 1 && Number(sp.period) <= max ? Number(sp.period) : last.period;
  const v = await loadForPage(getVatReturnSpec, { year, period }, ctx);
  const history = await loadForPage(listVatReturnsSpec, {}, ctx);
  const money = (x: string) => formatMoney(x, locale);
  const periodLabel = (p: number) => (settings.regime === "MONTHLY" ? t(`month_${p}`) : t("quarter", { n: p }));
  const years = Array.from({ length: 6 }, (_, i) => today.getUTCFullYear() - i);
  return (
    <>
      <PageHeader title={t("vatTitle")} description={t("vatDescription")} />
      <p role="note" className="mb-4 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">{t("vatExpertNotice")}</p>
      <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_22rem]">
        <form className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm font-medium">{t("year")}
            <Select name="year" defaultValue={String(year)}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</Select>
          </label>
          <label className="grid gap-1 text-sm font-medium">{settings.regime === "MONTHLY" ? t("month") : t("quarterLabel")}
            <Select name="period" defaultValue={String(period)}>{Array.from({ length: max }, (_, i) => i + 1).map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}</Select>
          </label>
          <Button type="submit" variant="secondary">{t("show")}</Button>
        </form>
        <VatSettingsForm settings={settings} canEdit={ctx.permissions.has("accounting.vat.update")} />
      </div>

      <Card className="mb-4 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">
            {t("vatPeriodTitle", { period: periodLabel(v.period), year: v.year })}{" "}
            <span className="text-sm text-muted">({formatDate(new Date(`${v.startDate}T00:00:00Z`), locale, "UTC")} – {formatDate(new Date(`${v.endDate}T00:00:00Z`), locale, "UTC")} · {t(`basis_${v.basis}`)} · {t("prorataShort", { value: v.prorata })})</span>
          </p>
          {v.filed ? <Badge tone="success">{t("vatFiled", { date: formatDate(v.filed.createdAt, locale) })}</Badge> : v.blocker ? <Badge tone="warning">{t(`blocker_${v.blocker.replace("errors.", "")}`)}</Badge> : <Badge tone="info">{t("vatDraft")}</Badge>}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-sm font-semibold">{t("vatCollected")}</p>
            <Table>
              <thead><Tr><Th>{t("rate")}</Th><Th className="text-end">{t("baseHt")}</Th><Th className="text-end">{t("vatAmount")}</Th></Tr></thead>
              <tbody>
                {v.collected.rows.length === 0 ? <Tr><Td colSpan={3} className="text-muted">{t("vatNothing")}</Td></Tr> : v.collected.rows.map((r) => (
                  <Tr key={r.rate}><Td dir="ltr">{Number(r.rate)} %</Td><Td className="text-end tabular-nums" dir="ltr">{money(r.base)}</Td><Td className="text-end tabular-nums" dir="ltr">{money(r.vat)}</Td></Tr>
                ))}
              </tbody>
              <tfoot><Tr><Td colSpan={2} className="font-semibold">{t("totalCollected")}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{money(v.collected.total)}</Td></Tr></tfoot>
            </Table>
            {Number(v.collected.adjustments) ? <p className="mt-1 text-xs text-muted">{t("vatAdjustments", { amount: money(v.collected.adjustments) })}</p> : null}
          </div>
          <div>
            <p className="mb-1 text-sm font-semibold">{t("vatDeductible")}</p>
            <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
              <dt>{t("dedServices")}</dt><dd className="text-end tabular-nums" dir="ltr">{money(v.deductible.services)}</dd>
              <dt>{t("dedPurchases")}</dt><dd className="text-end tabular-nums" dir="ltr">{money(v.deductible.purchases)}</dd>
              <dt>{t("dedFixedAssets")}</dt><dd className="text-end tabular-nums" dir="ltr">{money(v.deductible.fixedAssets)}</dd>
              {Number(v.deductible.reversals) ? <><dt>{t("dedReversals")}</dt><dd className="text-end tabular-nums" dir="ltr">−{money(v.deductible.reversals)}</dd></> : null}
              <dt>{t("dedAfterProrata", { value: v.prorata })}</dt><dd className="text-end font-semibold tabular-nums" dir="ltr">{money(v.deductible.afterProrata)}</dd>
              <dt>{t("previousCredit")}</dt><dd className="text-end tabular-nums" dir="ltr">{money(v.previousCredit)}</dd>
              <dt className="mt-2 font-bold">{t("vatDue")}</dt><dd className="mt-2 text-end font-bold tabular-nums" dir="ltr">{money(v.due)}</dd>
              <dt className="font-bold">{t("carriedCredit")}</dt><dd className="text-end font-bold tabular-nums" dir="ltr">{money(v.carriedCredit)}</dd>
            </dl>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {v.deductible.rows.length > 0 ? (v.ifNumber
            ? <a href={`/accounting/vat/rd?year=${v.year}&period=${v.period}`} className={buttonClass("secondary")}><Download className="h-4 w-4" aria-hidden />{t("downloadRd")}</a>
            : <span className="text-sm text-danger">{t("rdNeedsIf")} <Link href="/settings/company" className="underline">{t("companySettings")}</Link></span>) : null}
          {!v.filed && v.canFile && ctx.permissions.has("accounting.vat.validate") ? <FileVatReturnButton year={v.year} period={v.period} label={periodLabel(v.period)} due={money(v.due)} credit={money(v.carriedCredit)} /> : null}
          {v.filed?.entryNumber ? <span className="text-sm text-muted">{t("vatEntry", { number: v.filed.entryNumber })}</span> : null}
        </div>
      </Card>

      {v.deductible.nonDeductible.length > 0 ? (
        <Card className="mb-4 overflow-x-auto">
          <p className="border-b border-border px-4 py-2 text-sm font-semibold">{t("nonDeductibleTitle")}</p>
          <Table>
            <thead><Tr><Th>{t("piece")}</Th><Th>{t("lineLabel")}</Th><Th>{t("reason")}</Th><Th className="text-end">{t("vatAmount")}</Th></Tr></thead>
            <tbody>{v.deductible.nonDeductible.map((n, i) => (
              <Tr key={i}><Td className="font-mono" dir="ltr">{n.source.slice(3)}</Td><Td>{n.label}</Td><Td>{t(`nd_${n.reason}`)}</Td><Td className="text-end tabular-nums" dir="ltr">{money(n.vat)}</Td></Tr>
            ))}</tbody>
          </Table>
        </Card>
      ) : null}

      <Card className="mb-4 overflow-x-auto">
        <p className="border-b border-border px-4 py-2 text-sm font-semibold">{t("rdTitle", { count: v.deductible.rows.length })}</p>
        {v.deductible.rows.length === 0 ? <p className="px-4 py-3 text-sm text-muted">{t("vatNothing")}</p> : (
          <Table>
            <thead><Tr><Th>#</Th><Th>{t("invoiceRef")}</Th><Th>{t("supplier")}</Th><Th>{t("ifIce")}</Th><Th className="text-end">{t("baseHt")}</Th><Th className="text-end">{t("rate")}</Th><Th className="text-end">{t("vatAmount")}</Th><Th>{t("paymentMode")}</Th><Th>{t("paymentDate")}</Th><Th>{t("invoiceDate")}</Th></Tr></thead>
            <tbody>{v.deductible.rows.map((r, i) => (
              <Tr key={i}>
                <Td dir="ltr">{i + 1}</Td><Td dir="ltr">{r.num}</Td><Td>{r.supplier}</Td>
                <Td dir="ltr" className="text-xs">{r.if ?? <span className="text-danger">{t("missingIf")}</span>}<br />{r.ice ?? ""}</Td>
                <Td className="text-end tabular-nums" dir="ltr">{money(r.mht)}</Td><Td className="text-end" dir="ltr">{Number(r.rate)} %</Td><Td className="text-end tabular-nums" dir="ltr">{money(r.tva)}</Td>
                <Td>{t(`method_${r.method}`)}</Td><Td dir="ltr">{r.paymentDate}</Td><Td dir="ltr">{r.invoiceDate}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Card>

      {history.length > 0 ? (
        <Card className="overflow-x-auto">
          <p className="border-b border-border px-4 py-2 text-sm font-semibold">{t("vatHistory")}</p>
          <Table>
            <thead><Tr><Th>{t("vatPeriod")}</Th><Th className="text-end">{t("totalCollected")}</Th><Th className="text-end">{t("vatDeductible")}</Th><Th className="text-end">{t("vatDue")}</Th><Th className="text-end">{t("carriedCredit")}</Th><Th>{t("filedOn")}</Th></Tr></thead>
            <tbody>{history.map((h) => (
              <Tr key={h.id}>
                <Td><Link className="text-accent hover:underline" href={`/accounting/vat?year=${h.year}&period=${h.period}`}>{h.regime === "MONTHLY" ? t(`month_${h.period}`) : t("quarter", { n: h.period })} {h.year}</Link></Td>
                <Td className="text-end tabular-nums" dir="ltr">{money(h.collected)}</Td><Td className="text-end tabular-nums" dir="ltr">{money(h.deductible)}</Td>
                <Td className="text-end tabular-nums" dir="ltr">{money(h.due)}</Td><Td className="text-end tabular-nums" dir="ltr">{money(h.carriedCredit)}</Td>
                <Td dir="ltr">{formatDate(h.createdAt, locale)}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        </Card>
      ) : null}
      <p className="mt-3 text-xs text-muted">{t("vatHelp")}</p>
    </>
  );
}
