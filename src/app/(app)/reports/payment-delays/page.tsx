import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, Download, Scale } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getPaymentDelaysDeclarationSpec } from "@/modules/payment-terms/declaration";
import { quarterOf } from "@/modules/payment-terms/law";
import { casablancaToday } from "@/platform/fiscal/rates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";
import { PrintButton } from "@/components/ui/print-button";

// Loi 69-21, art. 78-3 et 78-4 : état trimestriel des factures fournisseurs payées hors délai ou impayées.
export default async function PaymentDelaysPage({ searchParams }: { searchParams: Promise<{ year?: string; quarter?: string }> }) {
  const ctx = await pageContext("/reports/payment-delays");
  const sp = await searchParams;
  const t = await getTranslations("paymentLaw");
  const tr = await getTranslations("reports");
  const tp = await getTranslations("payments");
  const locale = (await getLocale()) as Locale;
  const r = await loadForPage(getPaymentDelaysDeclarationSpec, { year: sp.year ?? "", quarter: sp.quarter ?? "" }, ctx);
  const canExport = ctx.permissions.has("reports.analytics.export");
  const now = quarterOf(casablancaToday());
  const years = Array.from({ length: now.year - 2023 + 1 }, (_, i) => now.year - i);
  const m = (v: string) => formatMoney(v, locale);
  const q = `year=${r.year}&quarter=${r.quarter}`;
  return (
    <>
      <PageHeader title={t("declarationTitle")} description={t("declarationHelp")}
        actions={<span className="flex flex-wrap gap-2 print:hidden">
          {canExport ? <><a href={`/reports/export?kind=delays&${q}&format=xlsx`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" aria-hidden />{tr("exportXlsx")}</a>
            <a href={`/reports/export?kind=delays&${q}&format=csv`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" aria-hidden />{tr("exportCsv")}</a></> : null}
          <PrintButton label={tr("print")} />
        </span>} />

      <form method="get" className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
        <label className="text-sm"><span className="mb-1 block text-muted">{t("year")}</span>
          <Select name="year" defaultValue={String(r.year)}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</Select>
        </label>
        <label className="text-sm"><span className="mb-1 block text-muted">{t("quarter")}</span>
          <Select name="quarter" defaultValue={String(r.quarter)}>{[1, 2, 3, 4].map((x) => <option key={x} value={x}>{t(`q${x}`)}</option>)}</Select>
        </label>
        <Button type="submit" variant="secondary" size="sm">{t("show")}</Button>
      </form>

      {r.status !== "SUBJECT" ? (
        <p className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm text-warning" role="note">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{r.status === "EXEMPT" ? t("declExempt") : t("declNoTurnover")}
        </p>
      ) : null}
      {r.missingRate || r.usesUnverifiedRate ? (
        <p className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm text-warning" role="note">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{r.missingRate ? t("rateMissing") : t("rateUnverified")}
        </p>
      ) : null}

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("declarant")} />
          <CardBody>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">{t("legalName")}</dt><dd className="font-medium">{r.company?.legalName ?? "—"}</dd></div>
              <div><dt className="text-muted">ICE</dt><dd dir="ltr" style={{ textAlign: "start" }}>{r.company?.ice ?? "—"}</dd></div>
              <div><dt className="text-muted">{t("ifNumber")}</dt><dd dir="ltr" style={{ textAlign: "start" }}>{r.company?.ifNumber ?? "—"}</dd></div>
              <div><dt className="text-muted">{t("rc")}</dt><dd dir="ltr" style={{ textAlign: "start" }}>{r.company?.rcNumber ? `${r.company.rcNumber}${r.company.rcCity ? ` — ${r.company.rcCity}` : ""}` : "—"}</dd></div>
              <div className="sm:col-span-2"><dt className="text-muted">{t("address")}</dt><dd>{[r.company?.address, r.company?.city].filter(Boolean).join(", ") || "—"}</dd></div>
              <div><dt className="text-muted">{t("period")}</dt><dd dir="ltr" style={{ textAlign: "start" }}>{r.from} → {r.to}</dd></div>
              <div><dt className="text-muted">{t("turnover")}</dt><dd dir="ltr" style={{ textAlign: "start" }}>{r.turnover.amountHt ? `${m(r.turnover.amountHt)}${r.turnover.year ? ` (${r.turnover.year})` : ""}` : "—"}</dd></div>
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("summary")} />
          <CardBody>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">{t("totalLateTtc")}</dt><dd className="font-semibold tabular-nums" dir="ltr" style={{ textAlign: "start" }}>{m(r.totals.totalTtc)}</dd></div>
              <div><dt className="text-muted">{t("totalUnpaid")}</dt><dd className="tabular-nums" dir="ltr" style={{ textAlign: "start" }}>{m(r.totals.unpaid)}</dd></div>
              <div><dt className="text-muted">{t("totalPaidLate")}</dt><dd className="tabular-nums" dir="ltr" style={{ textAlign: "start" }}>{m(r.totals.paidLate)}</dd></div>
              <div><dt className="text-muted">{t("totalDisputed")}</dt><dd className="tabular-nums" dir="ltr" style={{ textAlign: "start" }}>{m(r.totals.disputedTtc)}</dd></div>
              <div><dt className="text-muted">{t("totalFine")}</dt><dd className="font-semibold tabular-nums text-danger" dir="ltr" style={{ textAlign: "start" }}>{m(r.totals.fine)}</dd></div>
              <div><dt className="text-muted">{t("totalProvisionalFine")}</dt><dd className="tabular-nums" dir="ltr" style={{ textAlign: "start" }}>{m(r.totals.provisionalFine)}</dd></div>
            </dl>
            <ul className="mt-3 list-disc space-y-1 ps-5 text-xs text-muted">
              <li>{t("deadline", { date: r.deadline })}</li>
              {r.certifier ? <li>{t(`certifyBy_${r.certifier}`)}</li> : null}
              {r.status === "SUBJECT" ? <li>{t("sanctionInfo", { amount: m(String(r.lateSanction)), perInvoice: m(String(r.incompleteInvoiceSanction)) })}</li> : null}
              <li>{t("provisionalInfo")}</li>
              <li>{t("portalInfo")}</li>
            </ul>
          </CardBody>
        </Card>
      </div>

      {r.rows.length === 0 ? <EmptyState icon={<Scale className="h-8 w-8" />} title={t("declEmpty")} description={t("declEmptyText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr>
              <Th>{t("invoice")}</Th><Th>{t("supplier")}</Th><Th>{t("dates")}</Th><Th className="text-end">{t("amountTtc")}</Th>
              <Th>{t("lateParts")}</Th><Th className="text-end">{t("fine")}</Th>
            </Tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <Tr key={x.invoiceId}>
                  <Td>
                    <a href={`/purchases/invoices/${x.invoiceId}`} className="text-accent hover:underline" dir="ltr">{x.supplierReference ?? x.number}</a>
                    {x.number ? <span className="block text-xs text-muted" dir="ltr">{x.number}</span> : null}
                    <span className="block max-w-xs truncate text-xs text-muted">{x.nature}</span>
                    {x.inDispute ? <Badge tone="warning">{t("inDisputeShort")}</Badge> : null}
                  </Td>
                  <Td>
                    {x.supplier.name}
                    <span className="block text-xs text-muted" dir="ltr">{[x.supplier.ice && `ICE ${x.supplier.ice}`, x.supplier.ifNumber && `IF ${x.supplier.ifNumber}`, x.supplier.rcNumber && `RC ${x.supplier.rcNumber}`].filter(Boolean).join(" · ")}</span>
                  </Td>
                  <Td className="text-xs" dir="ltr">
                    <span className="block">{t("issued")} {x.invoiceDate}</span>
                    {x.deliveryDate ? <span className="block">{t("delivered")} {x.deliveryDate}</span> : null}
                    <span className="block font-medium">{t("due")} {x.dueDate}</span>
                  </Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m(x.totalTtc)}</Td>
                  <Td className="text-xs">
                    {x.parts.map((p, i) => (
                      <span key={i} className="block">
                        {p.kind === "PAID_LATE" ? t("paidOn", { date: p.date }) : t("unpaidAt", { date: p.date })} — <span dir="ltr">{m(p.amount)}</span>
                        {" · "}{t("months", { n: p.months })}{x.fineApplies ? <> · <span dir="ltr">{p.ratePercent} %</span></> : null}
                        {p.method ? <> · {tp.has(`method_${p.method}`) ? tp(`method_${p.method}`) : p.method}{p.reference ? <span dir="ltr"> {p.reference}</span> : null}</> : null}
                      </span>
                    ))}
                    {!x.fineApplies ? <span className="block text-muted">{x.inDispute ? t("noFineDispute") : t("noFine")}</span> : null}
                  </Td>
                  <Td className="text-end tabular-nums" dir="ltr">
                    {Number(x.fine) ? <span className="block font-semibold text-danger">{m(x.fine)}</span> : null}
                    {Number(x.provisionalFine) ? <span className="block text-xs text-muted">{t("provisional")} {m(x.provisionalFine)}</span> : null}
                    {!Number(x.fine) && !Number(x.provisionalFine) ? "—" : null}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
