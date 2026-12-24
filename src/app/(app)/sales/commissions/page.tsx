import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Award } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { commissionsOverviewSpec, listCommissionRulesSpec } from "@/modules/sales/commissions";
import { deleteCommissionRuleAction } from "@/modules/sales/commission-actions";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { MarkPaid, RuleForm, TargetForm } from "./commission-forms";
import { monthParam, shiftMonth } from "./month";

export default async function CommissionsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/sales/commissions");
  const t = await getTranslations("commissions");
  const locale = (await getLocale()) as Locale;
  const month = monthParam(sp.month);
  const o = await loadForPage(commissionsOverviewSpec, { month }, ctx);
  const r = await loadForPage(listCommissionRulesSpec, {}, ctx);
  const canPay = ctx.permissions.has("sales.commissions.validate");
  const label = new Intl.DateTimeFormat(locale === "ar" ? "ar-MA" : locale === "en" ? "en-GB" : "fr-MA", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={o.manage ? <TargetForm reps={r.reps} month={month} /> : null} />
      <nav aria-label={t("monthNav")} className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Link href={`/sales/commissions?month=${shiftMonth(month, -1)}`} className="text-accent hover:underline">{t("previousMonth")}</Link>
        <span className="font-semibold capitalize">{label}</span>
        <Link href={`/sales/commissions?month=${shiftMonth(month, 1)}`} className="text-accent hover:underline">{t("nextMonth")}</Link>
        <form action="/sales/commissions" className="flex items-center gap-2">
          <input type="month" name="month" defaultValue={month} aria-label={t("month")} className="rounded-md border border-border-input bg-surface px-2 py-1" dir="ltr" />
          <button type="submit" className="text-accent hover:underline">{t("show")}</button>
        </form>
      </nav>
      <p className="mb-4 text-sm text-muted">{t("basisHelp")}</p>
      {o.rows.length === 0 ? <EmptyState icon={<Award className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} /> : (
        <Card className="mb-6 overflow-x-auto">
          <CardHeader title={t("monthTitle", { month: label })} />
          <Table>
            <thead><Tr><Th>{t("rep")}</Th><Th className="text-end">{t("targetHt")}</Th><Th className="text-end">{t("invoicedHt")}</Th><Th className="text-end">{t("achievement")}</Th><Th className="text-end">{t("collectedHt")}</Th><Th className="text-end">{t("commission")}</Th><Th>{t("payment")}</Th><Th /></Tr></thead>
            <tbody>
              {o.rows.map((x) => (
                <Tr key={x.membershipId}>
                  <Td>{x.name}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{x.targetHt ? formatMoney(x.targetHt, locale) : "—"}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(x.invoicedHt, locale)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{x.achievement !== null ? `${x.achievement} %` : "—"}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(x.collectedHt, locale)}</Td>
                  <Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(x.commission, locale)}</Td>
                  <Td>
                    {x.payout ? <Badge tone="success">{t("paidOn", { date: formatDate(x.payout.paidAt, locale) })}</Badge>
                      : canPay && o.ended && Number(x.commission) > 0 ? <MarkPaid membershipId={x.membershipId} name={x.name} month={month} amount={formatMoney(x.commission, locale)} />
                      : <span className="text-sm text-muted">{o.ended ? (Number(x.commission) > 0 ? t("due") : "—") : t("inProgress")}</span>}
                  </Td>
                  <Td className="text-end"><Link href={`/sales/commissions/${x.membershipId}?month=${month}`} className="text-accent hover:underline">{t("statement")}</Link></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
      <Card className="overflow-x-auto">
        <CardHeader title={t("rulesTitle")} description={t("rulesHelp")} actions={o.manage ? <RuleForm reps={r.reps} categories={r.categories} /> : undefined} />
        {r.rules.length === 0 ? <p className="p-4 text-sm text-muted">{t("noRules")}</p> : (
          <Table>
            <thead><Tr><Th>{t("rep")}</Th><Th>{t("category")}</Th><Th className="text-end">{t("rate")}</Th>{o.manage ? <Th /> : null}</Tr></thead>
            <tbody>
              {r.rules.map((x) => (
                <Tr key={x.id}>
                  <Td>{x.rep ?? t("allReps")}</Td>
                  <Td>{x.category ?? t("allCategories")}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{Number(x.ratePercent)} %</Td>
                  {o.manage ? <Td className="text-end"><ConfirmAction label={t("delete")} title={t("deleteRule")} message={t("deleteRuleConfirm")} confirmLabel={t("delete")} variant="danger" action={deleteCommissionRuleAction} payload={{ id: x.id }} successMessage={t("ruleDeleted")} /></Td> : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
