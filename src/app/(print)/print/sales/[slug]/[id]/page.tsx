import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import { amountInWords } from "@/platform/i18n/amount-in-words";
import { salesSpecs } from "@/modules/sales/documents/specs";
import { SALES_DOC_CONFIG, salesTypeFromSlug } from "@/modules/sales/documents/types";
import { getCompanyProfileSpec } from "@/modules/settings/company/specs";
import { Ltr, Party, printLocale, Sheet } from "../../../sheet";

type Snap = Record<string, string | number | null> | null;

export default async function PrintSalesDocument({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { slug, id } = await params;
  const type = salesTypeFromSlug(slug);
  if (!type) notFound();
  const lang = printLocale((await searchParams).lang);
  const ctx = await pageContext(`/print/sales/${slug}/${id}`);
  const d = await loadForPage(salesSpecs[type].get, { id }, ctx);
  const t = await getTranslations({ locale: lang, namespace: "sales" });
  const tp = await getTranslations({ locale: lang, namespace: "print" });
  const tu = await getTranslations({ locale: lang, namespace: "units" });
  // A validated document prints the identities frozen at validation; a draft prints the current profile.
  const profile = d.sellerSnapshot ? null : await loadForPage(getCompanyProfileSpec, {}, ctx).catch(() => null);
  const seller = (d.sellerSnapshot ?? profile) as Snap;
  const buyer = d.customerSnapshot as Snap;
  const money = (v: string) => formatMoney(v, lang);
  const date = (v: string) => formatDate(new Date(`${v}T00:00:00Z`), lang, "UTC");
  const s = (k: string) => (seller?.[k] == null || seller[k] === "" ? null : String(seller[k]));
  const b = (k: string) => (buyer?.[k] == null || buyer[k] === "" ? null : String(buyer[k]));
  const path = `/print/sales/${slug}/${id}`;
  return (
    <Sheet lang={lang} path={path} back={`/sales/${SALES_DOC_CONFIG[type].slug}/${id}`}>
      {d.status !== "VALIDATED" ? (
        <p className="mb-3 rounded border-2 border-red-700 p-2 text-center font-bold text-red-700">
          {d.status === "DRAFT" ? tp("draftWarning") : tp("cancelledWarning")}
        </p>
      ) : null}
      <header className="mb-4 flex flex-col gap-3 border-b-2 border-black pb-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6 print:flex-row print:items-start print:justify-between print:gap-6">
        <div>
          <p className="text-[16px] font-bold">{s("legalName") ?? "—"}</p>
          {s("tradeName") ? <p>{s("tradeName")}</p> : null}
          {s("legalForm") || s("capitalMad") ? <p>{[s("legalForm"), s("capitalMad") ? tp("capital", { amount: money(s("capitalMad")!) }) : null].filter(Boolean).join(" — ")}</p> : null}
          <p><bdi>{[s("address"), s("city")].filter(Boolean).join(", ")}</bdi></p>
          {s("phone") || s("email") ? <p><Ltr>{[s("phone"), s("email")].filter(Boolean).join(" · ")}</Ltr></p> : null}
        </div>
        <div className="text-end">
          <h1 className="text-[20px] font-bold uppercase">{t(`type_${type}`)}</h1>
          <p className="font-mono text-[14px]"><Ltr>{d.number ?? tp("noNumber")}</Ltr></p>
          <p>{tp("dated", { date: date(d.date) })}</p>
          {d.dueDate ? <p>{tp("dueOn", { date: date(d.dueDate) })}</p> : null}
          {d.validUntil ? <p>{tp("validUntil", { date: date(d.validUntil) })}</p> : null}
          {d.sourceDocument ? <p>{tp("reference", { type: t(`type_${d.sourceDocument.type}`), number: d.sourceDocument.number ?? "" })}</p> : null}
        </div>
      </header>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2">
        <Party title={tp("sellerIds")} lines={[
          s("ice") && <>ICE : <Ltr>{s("ice")}</Ltr></>,
          s("ifNumber") && <>{t("ifNumber")} : <Ltr>{s("ifNumber")}</Ltr></>,
          s("rcNumber") && <>{t("rc")} : <Ltr>{s("rcNumber")}</Ltr>{s("rcCity") ? ` — ${s("rcCity")}` : ""}</>,
          s("tpNumber") && <>{t("tpNumber")} : <Ltr>{s("tpNumber")}</Ltr></>,
          s("cnssNumber") && <>CNSS : <Ltr>{s("cnssNumber")}</Ltr></>,
          ]} />
        <Party title={t("customer")} lines={[
          b("name") ?? d.customerName,
          b("tradeName"),
          [b("billingAddress"), b("billingCity")].filter(Boolean).join(", "),
          type === "DELIVERY" && b("deliveryAddress") ? `${tp("deliverTo")} : ${[b("deliveryAddress"), b("deliveryCity")].filter(Boolean).join(", ")}` : null,
          b("ice") && (<>ICE : <Ltr>{b("ice")}</Ltr></>),
          b("ifNumber") && (<>{t("ifNumber")} : <Ltr>{b("ifNumber")}</Ltr></>),
          b("rcNumber") && (<>{t("rc")} : <Ltr>{b("rcNumber")}</Ltr>{b("rcCity") ? ` — ${b("rcCity")}` : ""}</>),
        ]} />
      </div>

      <div className="mb-3 overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[560px] border-collapse print:min-w-0">
        <thead>
          <tr className="border-y border-black bg-neutral-100 text-start text-[11px]">
            <th className="p-1.5 text-start">{t("description")}</th>
            <th className="p-1.5 text-start">{t("unit")}</th>
            <th className="p-1.5 text-end">{t("quantity")}</th>
            {type !== "DELIVERY" ? <>
              <th className="p-1.5 text-end">{t("unitPriceHt")}</th>
              <th className="p-1.5 text-end">{t("discount")}</th>
              <th className="p-1.5 text-end">{t("vat")}</th>
              <th className="p-1.5 text-end">{t("lineHt")}</th>
            </> : null}
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l) => (
            <tr key={l.id} className="border-b border-neutral-300 align-top">
              <td className="p-1.5"><bdi>{l.description}</bdi>{l.vatExemptionReason ? <span className="block text-[10px] text-neutral-600">{tp("exemption", { reason: l.vatExemptionReason })}</span> : null}</td>
              <td className="p-1.5">{tu(l.unit)}</td>
              <td className="p-1.5 text-end tabular-nums"><Ltr>{Number(l.quantity).toLocaleString(lang === "ar" ? "ar-MA-u-nu-latn" : `${lang}-MA`, { maximumFractionDigits: 3 })}</Ltr></td>
              {type !== "DELIVERY" ? <>
                <td className="p-1.5 text-end tabular-nums"><Ltr>{money(l.unitPriceHt)}</Ltr></td>
                <td className="p-1.5 text-end tabular-nums"><Ltr>{Number(l.discountPercent) ? `${Number(l.discountPercent)} %` : "—"}</Ltr></td>
                <td className="p-1.5 text-end"><Ltr>{Number(l.vatRate) ? `${Number(l.vatRate)} %` : t("exempt")}</Ltr></td>
                <td className="p-1.5 text-end tabular-nums"><Ltr>{money(l.lineHt)}</Ltr></td>
              </> : null}
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      {type !== "DELIVERY" ? (
        <div className="avoid-break mb-4">
        <table className="ms-auto mb-3 w-full border-collapse tabular-nums sm:w-[100mm] print:w-[100mm]">
          <tbody>
            <tr><td className="p-1">{t("totalHt")}</td><td className="p-1 text-end"><Ltr>{money(d.totalHt)}</Ltr></td></tr>
            {d.vatTotals.map((v) => (
              <tr key={v.vatCode}>
                <td className="p-1">{Number(v.vatRate) ? tp("vatOn", { rate: Number(v.vatRate), base: money(v.baseHt) }) : t("exemptBase")}</td>
                <td className="p-1 text-end"><Ltr>{money(Number(v.vatRate) ? v.vatAmount : v.baseHt)}</Ltr></td>
              </tr>
            ))}
            <tr className="border-t-2 border-black text-[14px] font-bold"><td className="p-1">{t("totalTtc")}</td><td className="p-1 text-end"><Ltr>{money(d.totalTtc)}</Ltr></td></tr>
          </tbody>
        </table>
        <p className="amount-words font-medium">{tp(`amountWords_${type}`, { amount: amountInWords(d.totalTtc, lang) })}</p>
        </div>
      ) : null}

      <footer className="avoid-break space-y-1 border-t border-neutral-300 pt-2">
        {d.paymentMode && type !== "DELIVERY" ? <p>{t("paymentMode")} : {t(`payment_${d.paymentMode}`)}</p> : null}
        {d.notes ? <p className="whitespace-pre-line" dir="auto">{d.notes}</p> : null}
        {/* Bank details for payment by transfer (not on delivery notes or credit notes, which are not paid). */}
        {s("rib") && (type === "QUOTE" || type === "SALES_ORDER" || type === "INVOICE") ? <p>{tp("bankDetails", { bank: s("bankName") ?? "", rib: s("rib") ?? "" })}</p> : null}
        <div className="mt-8 grid grid-cols-2 gap-6">
          {type === "QUOTE" ? <p className="h-20 border-t border-black pt-1">{tp("signCustomerAgreement")}</p> : type === "DELIVERY" ? <p className="h-20 border-t border-black pt-1">{tp("signCustomer")}</p> : <span />}
          <p className="h-20 border-t border-black pt-1">{tp("signSeller")}</p>
        </div>
      </footer>
    </Sheet>
  );
}
