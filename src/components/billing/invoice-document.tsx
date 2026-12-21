import { getTranslations } from "next-intl/server";
import { TriangleAlert } from "lucide-react";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";

export type InvoiceView = {
  number: string; kind: string; status: string; creditedNumber: string | null;
  planName: unknown; periodStart: Date; periodEnd: Date; issuedAt: Date; dueAt: Date;
  amountHt: string; vatRate: string; vatAmount: string; amountTtc: string; vatRuleStatus: string;
  issuer: Record<string, string | null>; customer: Record<string, string | null>;
};

function Party({ title, p, t }: { title: string; p: Record<string, string | null>; t: (k: string) => string }) {
  const line = (label: string, v: string | null | undefined) => (v ? <p><span className="text-muted">{label} : </span><span dir="ltr">{v}</span></p> : null);
  return (
    <div className="text-sm leading-6">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>
      <p className="font-semibold">{p.legalName}</p>
      {p.address ? <p>{p.address}</p> : null}
      {p.city ? <p>{p.city}</p> : null}
      {line(t("ice"), p.ice)}
      {line(t("if"), p.taxId ?? p.ifNumber)}
      {line(t("rc"), (p.rc ?? p.rcNumber) ? `${p.rc ?? p.rcNumber}${p.rcCity ? ` (${p.rcCity})` : ""}` : null)}
      {line(t("tp"), p.tp)}
      {line(t("email"), p.email)}
      {line(t("phone"), p.phone)}
    </div>
  );
}

/** Printable subscription invoice or credit note (fr/ar/en, RTL follows the page direction). */
export async function InvoiceDocument({ invoice, locale }: { invoice: InvoiceView; locale: Locale }) {
  const t = await getTranslations("invoiceDoc");
  const tl = (k: string) => t(k);
  const plan = (() => { const m = invoice.planName as Record<string, string>; return m?.[locale] ?? m?.fr ?? ""; })();
  const credit = invoice.kind === "CREDIT_NOTE";
  const money = (v: string) => formatMoney(v, locale);
  return (
    <article className="invoice-document mx-auto max-w-3xl rounded-lg border border-border bg-surface p-8 print:border-0 print:p-0" data-testid="invoice-document">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
        <div>
          <h1 className="text-2xl font-semibold">{credit ? t("creditNote") : t("invoice")}</h1>
          <p dir="ltr" className="mt-1 font-mono text-lg">{invoice.number}</p>
          {credit && invoice.creditedNumber ? <p className="mt-1 text-sm text-muted">{t("creditFor", { number: invoice.creditedNumber })}</p> : null}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">{t("issuedAt")}</dt><dd>{formatDate(invoice.issuedAt, locale)}</dd>
          {!credit ? <><dt className="text-muted">{t("dueAt")}</dt><dd>{formatDate(invoice.dueAt, locale)}</dd></> : null}
          <dt className="text-muted">{t("status")}</dt><dd>{t(`status_${invoice.status}`)}</dd>
        </dl>
      </header>

      {invoice.vatRuleStatus !== "VALIDATED" ? (
        <p role="note" className="mt-4 flex gap-2 rounded-md border border-warning/40 bg-warning-subtle p-3 text-sm text-warning">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />{t("vatUnverified")}
        </p>
      ) : null}

      <section className="mt-6 grid gap-6 md:grid-cols-2">
        <Party title={t("issuer")} p={invoice.issuer} t={tl} />
        <Party title={t("customer")} p={invoice.customer} t={tl} />
      </section>

      <table className="mt-8 w-full text-sm">
        <thead>
          <tr className="border-b border-border text-start text-muted"><th className="py-2 text-start font-medium">{t("designation")}</th><th className="py-2 text-end font-medium">{t("amountHt")}</th></tr>
        </thead>
        <tbody>
          <tr className="border-b border-border">
            <td className="py-3">{t("line", { plan, from: formatDate(invoice.periodStart, locale), to: formatDate(invoice.periodEnd, locale) })}</td>
            <td className="py-3 text-end tabular-nums">{money(invoice.amountHt)}</td>
          </tr>
        </tbody>
      </table>

      <dl className="ms-auto mt-4 grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted">{t("totalHt")}</dt><dd className="text-end tabular-nums">{money(invoice.amountHt)}</dd>
        <dt className="text-muted">{t("vat", { rate: Number(invoice.vatRate).toLocaleString(locale === "en" ? "en" : "fr") })}</dt><dd className="text-end tabular-nums">{money(invoice.vatAmount)}</dd>
        <dt className="border-t border-border pt-2 font-semibold">{t("totalTtc")}</dt><dd className="border-t border-border pt-2 text-end font-semibold tabular-nums">{money(invoice.amountTtc)}</dd>
      </dl>

      {!credit && invoice.issuer.rib ? (
        <footer className="mt-8 border-t border-border pt-4 text-sm">
          <p className="font-medium">{t("paymentTitle")}</p>
          <p className="mt-1">{t("paymentText", { bank: invoice.issuer.bankName ?? "" })} <span dir="ltr" className="font-mono">{invoice.issuer.rib}</span></p>
          <p className="mt-1 text-muted">{t("paymentReference", { number: invoice.number })}</p>
        </footer>
      ) : null}
    </article>
  );
}
