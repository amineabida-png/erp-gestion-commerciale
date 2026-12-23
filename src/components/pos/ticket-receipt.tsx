import Decimal from "decimal.js";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import type { SellerSnapshot } from "@/modules/sales/documents/seller";

export type ReceiptData = {
  number: string;
  soldAt: Date;
  seller: SellerSnapshot | null;
  registerCode: string;
  lines: { description: string; quantity: string; unitPriceHt: string; discountPercent: string; lineHt: string; vatRate: string }[];
  vat: { vatRate: string; baseHt: string; vatAmount: string }[];
  totalHt: string; totalVat: string; totalTtc: string;
  cashAmount: string; cardAmount: string; stampAmount: string; cashReceived: string; changeGiven: string;
  status: "VALIDATED" | "CANCELLED";
  offline: boolean;
};

const qty = (q: string) => new Decimal(q).toString();
/** Time of sale in Casablanca, latin digits (date and time kept in a fixed order, also in Arabic). */
const time = (d: Date) => new Intl.DateTimeFormat("fr-MA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" }).format(d);

/**
 * Till ticket, 80 mm wide (CGI 2026 art. 145-III, last paragraph): date, seller identity, product, quantity and price
 * with the VAT; plus the seller's ICE, IF and TP, the payment and the cash stamp (art. 252-I-B) when there is one.
 * Rendered by the server (reprint page) and by the sales screen from local data (offline ticket).
 */
export type ReceiptLabels = (key: string, values?: Record<string, string | number>) => string;

/** `tr` translates in the ticket's own language ("pos" namespace), which may differ from the interface language. */
export function TicketReceipt({ ticket: t, locale, tr }: { ticket: ReceiptData; locale: Locale; tr: ReceiptLabels }) {
  const m = (v: string) => formatMoney(v, locale);
  const s = t.seller;
  const dir = locale === "ar" ? "rtl" : "ltr";
  return (
    <div className={`receipt-body mx-auto w-[80mm] bg-white p-3 text-[12px] ${locale === "ar" ? "font-[family-name:var(--font-plex-arabic)]" : "font-mono"} leading-snug text-black`} dir={dir} lang={locale}>
      <header className="text-center">
        <p className="text-[14px] font-bold">{s?.tradeName || s?.legalName || "—"}</p>
        {s?.tradeName && s.legalName ? <p>{s.legalName}{s.legalForm ? ` (${s.legalForm})` : ""}</p> : null}
        {s?.address ? <p><bdi>{s.address}{s.city ? `, ${s.city}` : ""}</bdi></p> : null}
        {s?.phone ? <p dir="ltr">{s.phone}</p> : null}
        <p><bdi>{tr("ice")} {s?.ice ?? "—"}</bdi> · <bdi>{tr("ifNumber")} {s?.ifNumber ?? "—"}</bdi></p>
        <p><bdi>{tr("tp")} {s?.tpNumber ?? "—"}</bdi>{s?.rcNumber ? <> · <bdi>{tr("rc")} {s.rcNumber}{s.rcCity ? ` ${s.rcCity}` : ""}</bdi></> : null}</p>
      </header>
      <hr className="my-2 border-dashed border-black" />
      <p className="text-center text-[13px] font-bold">{tr("receiptHeading")}</p>
      <p className="flex justify-between"><span>{tr("number")}</span><bdi dir="ltr">{t.number}</bdi></p>
      <p className="flex justify-between"><span>{tr("date")}</span><bdi dir="ltr">{formatDate(t.soldAt, locale).replace(/[\u200e\u200f\u061c]/g, "")} {time(t.soldAt)}</bdi></p>
      {t.status === "CANCELLED" ? <p className="my-1 border border-black text-center font-bold">{tr("cancelledStamp")}</p> : null}
      <hr className="my-2 border-dashed border-black" />
      <ul className="space-y-1">
        {t.lines.map((l, i) => (
          <li key={i}>
            <p>{l.description}</p>
            <p className="flex justify-between gap-2">
              <span dir="ltr">{qty(l.quantity)} × {m(l.unitPriceHt)}{new Decimal(l.discountPercent).gt(0) ? ` −${new Decimal(l.discountPercent).toString()} %` : ""}</span>
              <span dir="ltr">{m(l.lineHt)}</span>
            </p>
            <p className="text-[11px]">{new Decimal(l.vatRate).isZero() ? tr("exempt") : tr("vatRate", { rate: new Decimal(l.vatRate).toString() })}</p>
          </li>
        ))}
      </ul>
      <hr className="my-2 border-dashed border-black" />
      <dl className="space-y-0.5">
        <div className="flex justify-between"><dt>{tr("totalHt")}</dt><dd dir="ltr">{m(t.totalHt)}</dd></div>
        {t.vat.map((v) => (
          <div key={v.vatRate} className="flex justify-between">
            <dt>{new Decimal(v.vatRate).isZero() ? tr("exempt") : tr("vatOn", { rate: new Decimal(v.vatRate).toString(), base: m(v.baseHt) })}</dt>
            <dd dir="ltr">{m(v.vatAmount)}</dd>
          </div>
        ))}
        <div className="flex justify-between text-[14px] font-bold"><dt>{tr("total")}</dt><dd dir="ltr">{m(t.totalTtc)}</dd></div>
      </dl>
      <hr className="my-2 border-dashed border-black" />
      <dl className="space-y-0.5">
        {new Decimal(t.cashAmount).gt(0) ? <div className="flex justify-between"><dt>{tr("cash")}</dt><dd dir="ltr">{m(t.cashAmount)}</dd></div> : null}
        {new Decimal(t.stampAmount).gt(0) ? <div className="flex justify-between"><dt>{tr("stamp")}</dt><dd dir="ltr">{m(t.stampAmount)}</dd></div> : null}
        {new Decimal(t.cardAmount).gt(0) ? <div className="flex justify-between"><dt>{tr("card")}</dt><dd dir="ltr">{m(t.cardAmount)}</dd></div> : null}
        {new Decimal(t.cashAmount).gt(0) ? (
          <>
            <div className="flex justify-between"><dt>{tr("received")}</dt><dd dir="ltr">{m(t.cashReceived)}</dd></div>
            <div className="flex justify-between"><dt>{tr("change")}</dt><dd dir="ltr">{m(t.changeGiven)}</dd></div>
          </>
        ) : null}
      </dl>
      <hr className="my-2 border-dashed border-black" />
      <p className="text-center">{tr("registerLine", { code: t.registerCode })}{t.offline ? ` · ${tr("offlineMade")}` : ""}</p>
      <p className="text-center" dir="auto">{s?.ticketFooter || tr("thanks")}</p>
    </div>
  );
}
