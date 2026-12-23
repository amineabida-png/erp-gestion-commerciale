import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import { amountInWords } from "@/platform/i18n/amount-in-words";
import { getPaymentSpec } from "@/modules/sales/payments/specs";
import { getCompanyProfileSpec } from "@/modules/settings/company/specs";
import { Ltr, Party, printLocale, Sheet } from "../../sheet";

export default async function PrintReceipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { id } = await params;
  const lang = printLocale((await searchParams).lang);
  const ctx = await pageContext(`/print/payments/${id}`);
  const p = await loadForPage(getPaymentSpec, { id }, ctx);
  const c = await loadForPage(getCompanyProfileSpec, {}, ctx).catch(() => null);
  const t = await getTranslations({ locale: lang, namespace: "payments" });
  const tp = await getTranslations({ locale: lang, namespace: "print" });
  const money = (v: string) => formatMoney(v, lang);
  return (
    <Sheet lang={lang} path={`/print/payments/${id}`} back={`/sales/payments/${id}`}>
      {p.status === "CANCELLED" ? <p className="mb-3 rounded border-2 border-red-700 p-2 text-center font-bold text-red-700">{tp("cancelledWarning")}</p> : null}
      <header className="mb-4 flex flex-col gap-3 border-b-2 border-black pb-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6 print:flex-row print:items-start print:justify-between print:gap-6">
        <div>
          <p className="text-[16px] font-bold">{c?.legalName ?? "—"}</p>
          <p><bdi>{[c?.address, c?.city].filter(Boolean).join(", ")}</bdi></p>
          {c?.ice ? <p>ICE : <Ltr>{c.ice}</Ltr></p> : null}
          {c?.ifNumber ? <p>IF : <Ltr>{c.ifNumber}</Ltr></p> : null}
        </div>
        <div className="text-end">
          <h1 className="text-[20px] font-bold uppercase">{t("receipt")}</h1>
          <p className="font-mono text-[14px]"><Ltr>{p.number}</Ltr></p>
          <p>{tp("dated", { date: formatDate(p.date, lang, "UTC") })}</p>
        </div>
      </header>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2">
        <Party title={t("receivedFrom")} lines={[p.customer.name, p.customer.ice ? `ICE : ${p.customer.ice}` : null]} />
        <Party title={t("method")} lines={[t(`method_${p.method}`), p.reference, p.bankName, p.dueDate ? t("dueOn", { date: formatDate(p.dueDate, lang, "UTC") }) : null]} />
      </div>
      <table className="mb-3 w-full border-collapse">
        <thead><tr className="border-y border-black bg-neutral-100"><th className="p-1.5 text-start">{t("invoice")}</th><th className="p-1.5 text-end">{t("amountApplied")}</th></tr></thead>
        <tbody>{p.allocations.map((a) => <tr key={a.invoiceId} className="border-b border-neutral-300"><td className="p-1.5"><Ltr>{a.invoiceNumber}</Ltr></td><td className="p-1.5 text-end tabular-nums"><Ltr>{money(a.amount)}</Ltr></td></tr>)}</tbody>
      </table>
      <div className="avoid-break mb-4">
      <table className="ms-auto mb-3 w-full border-collapse tabular-nums sm:w-[100mm] print:w-[100mm]">
        <tbody>
          <tr><td className="p-1">{t("amount")}</td><td className="p-1 text-end"><Ltr>{money(p.amount)}</Ltr></td></tr>
          {p.method === "ESPECES" ? <tr><td className="p-1">{p.stampRate ? t("stampAt", { rate: Number(p.stampRate).toLocaleString(lang) }) : t("stampExempt")}</td><td className="p-1 text-end"><Ltr>{money(p.stampAmount)}</Ltr></td></tr> : null}
          <tr className="border-t-2 border-black text-[14px] font-bold"><td className="p-1">{t("totalReceived")}</td><td className="p-1 text-end"><Ltr>{money(p.total)}</Ltr></td></tr>
        </tbody>
      </table>
      <p className="amount-words font-medium">{tp("amountWords_RECEIPT", { amount: amountInWords(p.total, lang) })}</p>
      </div>
      {p.method === "ESPECES" ? <p>{t("settledInCash")}</p> : null}
      {p.notes ? <p className="whitespace-pre-line" dir="auto">{p.notes}</p> : null}
      <div className="avoid-break mt-10 grid grid-cols-2 gap-6"><span /><p className="h-20 border-t border-black pt-1">{tp("signSeller")}</p></div>
    </Sheet>
  );
}
