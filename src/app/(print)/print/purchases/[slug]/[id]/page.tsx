import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import { purchaseSpecs } from "@/modules/purchases/documents/specs";
import { PURCHASE_DOC_CONFIG, purchaseTypeFromSlug } from "@/modules/purchases/documents/types";
import { getSupplierSpec } from "@/modules/purchases/suppliers/specs";
import { getCompanyProfileSpec } from "@/modules/settings/company/specs";
import { Ltr, Party, printLocale, Sheet } from "../../../sheet";

type Snap = Record<string, string | number | null> | null;

/** Request for quotation and purchase order, as sent to the supplier (issued by the company, addressed to the supplier). */
export default async function PrintPurchaseDocument({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { slug, id } = await params;
  const type = purchaseTypeFromSlug(slug);
  if (type !== "REQUEST" && type !== "ORDER") notFound();
  const lang = printLocale((await searchParams).lang);
  const ctx = await pageContext(`/print/purchases/${slug}/${id}`);
  const d = await loadForPage(purchaseSpecs[type].get, { id }, ctx);
  const t = await getTranslations({ locale: lang, namespace: "purchases" });
  const ts = await getTranslations({ locale: lang, namespace: "sales" });
  const tp = await getTranslations({ locale: lang, namespace: "print" });
  const tu = await getTranslations({ locale: lang, namespace: "units" });
  const company = (await loadForPage(getCompanyProfileSpec, {}, ctx).catch(() => null)) as unknown as Snap;
  // Frozen at validation; a draft shows the current supplier record when the reader may see it.
  const supplier = (d.supplierSnapshot ?? (ctx.permissions.has("purchases.suppliers.view") ? await loadForPage(getSupplierSpec, { id: d.supplierId }, ctx) : null)) as unknown as Snap;
  const money = (v: string) => formatMoney(v, lang);
  const date = (v: string) => formatDate(new Date(`${v}T00:00:00Z`), lang, "UTC");
  const c = (k: string) => (company?.[k] == null || company[k] === "" ? null : String(company[k]));
  const s = (k: string) => (supplier?.[k] == null || supplier[k] === "" ? null : String(supplier[k]));
  const priced = type === "ORDER";
  return (
    <Sheet lang={lang} path={`/print/purchases/${slug}/${id}`} back={`/purchases/${PURCHASE_DOC_CONFIG[type].slug}/${id}`}>
      {d.status !== "VALIDATED" ? (
        <p className="mb-3 rounded border-2 border-red-700 p-2 text-center font-bold text-red-700">{d.status === "DRAFT" ? tp("draftWarning") : tp("cancelledWarning")}</p>
      ) : null}
      <header className="mb-4 flex flex-col gap-3 border-b-2 border-black pb-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6 print:flex-row print:items-start print:justify-between print:gap-6">
        <div>
          <p className="text-[16px] font-bold">{c("legalName") ?? "—"}</p>
          <p><bdi>{[c("address"), c("city")].filter(Boolean).join(", ")}</bdi></p>
          {c("phone") || c("email") ? <p><Ltr>{[c("phone"), c("email")].filter(Boolean).join(" · ")}</Ltr></p> : null}
          {c("ice") ? <p>ICE : <Ltr>{c("ice")}</Ltr></p> : null}
          {c("ifNumber") ? <p>{ts("ifNumber")} : <Ltr>{c("ifNumber")}</Ltr></p> : null}
        </div>
        <div className="text-end">
          <h1 className="text-[20px] font-bold uppercase">{t(`type_${type}`)}</h1>
          <p className="font-mono text-[14px]"><Ltr>{d.number ?? tp("noNumber")}</Ltr></p>
          <p>{tp("dated", { date: date(d.date) })}</p>
          {d.sourceDocument ? <p>{tp("reference", { type: t(`type_${d.sourceDocument.type}`), number: d.sourceDocument.number ?? "" })}</p> : null}
        </div>
      </header>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2">
        <span />
        <Party title={t("supplier")} lines={[
          s("name") ?? d.supplierName,
          [s("address"), s("city")].filter(Boolean).join(", "),
          s("ice") && <>ICE : <Ltr>{s("ice")}</Ltr></>,
          s("contactName") && <>{t("contactName")} : {s("contactName")}</>,
        ]} />
      </div>

      <div className="mb-3 overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[520px] border-collapse print:min-w-0">
          <thead>
            <tr className="border-y border-black bg-neutral-100 text-[11px]">
              <th className="p-1.5 text-start">{ts("description")}</th>
              <th className="p-1.5 text-start">{ts("unit")}</th>
              <th className="p-1.5 text-end">{ts("quantity")}</th>
              {priced ? <><th className="p-1.5 text-end">{t("unitCostHt")}</th><th className="p-1.5 text-end">{ts("discount")}</th><th className="p-1.5 text-end">{ts("vat")}</th><th className="p-1.5 text-end">{ts("lineHt")}</th></> : null}
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-b border-neutral-300 align-top">
                <td className="p-1.5"><bdi>{l.description}</bdi></td>
                <td className="p-1.5">{tu(l.unit)}</td>
                <td className="p-1.5 text-end tabular-nums"><Ltr>{Number(l.quantity).toLocaleString(lang === "ar" ? "ar-MA-u-nu-latn" : `${lang}-MA`, { maximumFractionDigits: 3 })}</Ltr></td>
                {priced ? <>
                  <td className="p-1.5 text-end tabular-nums"><Ltr>{money(l.unitPriceHt)}</Ltr></td>
                  <td className="p-1.5 text-end tabular-nums"><Ltr>{Number(l.discountPercent) ? `${Number(l.discountPercent)} %` : "—"}</Ltr></td>
                  <td className="p-1.5 text-end"><Ltr>{Number(l.vatRate) ? `${Number(l.vatRate)} %` : ts("exempt")}</Ltr></td>
                  <td className="p-1.5 text-end tabular-nums"><Ltr>{money(l.lineHt)}</Ltr></td>
                </> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {priced ? (
        <table className="avoid-break ms-auto mb-4 w-full border-collapse tabular-nums sm:w-[100mm] print:w-[100mm]">
          <tbody>
            <tr><td className="p-1">{ts("totalHt")}</td><td className="p-1 text-end"><Ltr>{money(d.totalHt)}</Ltr></td></tr>
            {d.vatTotals.map((v) => (
              <tr key={v.vatCode}>
                <td className="p-1">{Number(v.vatRate) ? tp("vatOn", { rate: Number(v.vatRate), base: money(v.baseHt) }) : ts("exemptBase")}</td>
                <td className="p-1 text-end"><Ltr>{money(Number(v.vatRate) ? v.vatAmount : v.baseHt)}</Ltr></td>
              </tr>
            ))}
            <tr className="border-t-2 border-black text-[14px] font-bold"><td className="p-1">{ts("totalTtc")}</td><td className="p-1 text-end"><Ltr>{money(d.totalTtc)}</Ltr></td></tr>
          </tbody>
        </table>
      ) : <p className="mb-4">{t("requestPrintHelp")}</p>}

      <footer className="avoid-break space-y-1 border-t border-neutral-300 pt-2">
        {d.paymentMode ? <p>{ts("paymentMode")} : {ts(`payment_${d.paymentMode}`)}</p> : null}
        {d.notes ? <p className="whitespace-pre-line" dir="auto">{d.notes}</p> : null}
        <div className="mt-8 grid grid-cols-2 gap-6">
          <span />
          <p className="h-20 border-t border-black pt-1">{t("signBuyer")}</p>
        </div>
      </footer>
    </Sheet>
  );
}
