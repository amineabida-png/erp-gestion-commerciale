import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getDunningLetterSpec } from "@/modules/dunning/specs";
import { PrintButton } from "@/components/ui/print-button";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

/** Reminder letter, printed in the language chosen when it was recorded (whatever the screen language). */
export default async function DunningLetterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/sales/dunning/${id}`);
  const ui = await getTranslations("dunning");
  const uiLocale = (await getLocale()) as Locale;
  const l = await loadForPage(getDunningLetterSpec, { id }, ctx);
  const t = await getTranslations({ locale: l.language, namespace: "dunningLetter" });
  const loc = l.language as Locale;
  const s = l.seller;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/sales/dunning" className="text-sm text-accent hover:underline">{ui("back")}</Link>
        <div className="flex items-center gap-3 text-sm text-muted">
          <span>{ui("history", { count: l.history.length })} · {l.history.map((h) => `${ui(`level_${h.level}`)} ${formatDate(day(h.date), uiLocale)}`).join(" · ")}</span>
          <PrintButton label={ui("print")} />
        </div>
      </div>
      <article lang={l.language} dir={l.language === "ar" ? "rtl" : "ltr"} className="mx-auto max-w-3xl rounded-lg border border-border bg-surface p-8 text-sm leading-relaxed print:max-w-none print:border-0 print:p-0">
        <header className="mb-8 flex flex-wrap justify-between gap-6">
          <div>
            <p className="text-base font-semibold">{s?.tradeName ?? s?.legalName ?? ""}</p>
            {s?.tradeName ? <p>{s.legalName}</p> : null}
            {s?.address ? <p>{s.address}</p> : null}
            {s?.city ? <p>{s.city}</p> : null}
            {s?.phone ? <p dir="ltr" className="text-start">{s.phone}</p> : null}
            {s?.email ? <p dir="ltr" className="text-start">{s.email}</p> : null}
            {s?.ice ? <p>{t("ice")} <span dir="ltr">{s.ice}</span></p> : null}
          </div>
          <div className="text-end">
            <p className="font-semibold">{l.customer.name}</p>
            {l.customer.address ? <p>{l.customer.address}</p> : null}
            {l.customer.city ? <p>{l.customer.city}</p> : null}
            {l.customer.ice ? <p>{t("ice")} <span dir="ltr">{l.customer.ice}</span></p> : null}
            <p className="mt-4">{t("dateLine", { city: s?.city ?? "", date: formatDate(day(l.date), loc) })}</p>
          </div>
        </header>
        <h1 className="mb-6 text-lg font-semibold">{t(`subject_${l.level}`)}</h1>
        <p className="mb-4">{t("salutation")}</p>
        <p className="mb-4">{t(`intro_${l.level}`, { amount: formatMoney(l.amountDue, loc) })}</p>
        <table className="mb-6 w-full border-collapse text-start">
          <thead><tr className="border-b border-border">
            <th className="py-2 text-start font-medium">{t("invoice")}</th><th className="py-2 text-start font-medium">{t("date")}</th>
            <th className="py-2 text-start font-medium">{t("dueDate")}</th><th className="py-2 text-end font-medium">{t("amountTtc")}</th>
          </tr></thead>
          <tbody>
            {l.invoices.map((i) => (
              <tr key={i.id} className="border-b border-border/60">
                <td className="py-1.5" dir="ltr">{i.number ?? "—"}</td><td className="py-1.5">{formatDate(day(i.date), loc)}</td>
                <td className="py-1.5">{i.dueDate ? formatDate(day(i.dueDate), loc) : "—"}</td><td className="py-1.5 text-end tabular-nums" dir="ltr">{formatMoney(i.totalTtc, loc)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3} className="pt-2 font-semibold">{t("remaining")}</td><td className="pt-2 text-end font-semibold tabular-nums" dir="ltr">{formatMoney(l.amountDue, loc)}</td></tr></tfoot>
        </table>
        <p className="mb-4">{t(`body_${l.level}`)}</p>
        {s?.rib ? <p className="mb-4">{t("payTo", { bank: s.bankName ?? "" })} <span dir="ltr" className="font-mono">{s.rib}</span></p> : null}
        <p className="mb-4">{t("ignore")}</p>
        <p className="mb-10">{t("closing")}</p>
        <p className="font-semibold">{s?.tradeName ?? s?.legalName ?? ""}</p>
      </article>
    </>
  );
}
