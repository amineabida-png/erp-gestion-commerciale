import { getTranslations } from "next-intl/server";
import type { Locale } from "@/platform/i18n/config";
import { formatMoney } from "@/platform/i18n/format";

const INTL = { fr: "fr-MA", ar: "ar-MA-u-nu-latn", en: "en-GB" } as const;

/** One series (sales excl. tax per month): accent bars, value on hover/focus, the same figures in a table. */
export async function SalesChart({ data, locale }: { data: { month: string; ht: string }[]; locale: Locale }) {
  const t = await getTranslations("dashboard");
  const max = Math.max(1, ...data.map((d) => Number(d.ht)));
  const label = (m: string) => new Intl.DateTimeFormat(INTL[locale], { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  return (
    <figure>
      <div className="flex h-40 items-end gap-[2px] border-b border-border" aria-hidden>
        {data.map((d) => (
          <div key={d.month} className="group relative flex h-full flex-1 items-end justify-center">
            <div className="w-full max-w-8 rounded-t bg-accent" style={{ height: Number(d.ht) > 0 ? `${(Number(d.ht) / max) * 100}%` : "0" }} />
            <span className="pointer-events-none absolute -top-1 z-10 hidden -translate-y-full whitespace-nowrap rounded bg-foreground px-2 py-1 text-xs text-background group-hover:block" dir="ltr">
              {label(d.month)} : {formatMoney(d.ht, locale)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[10px] text-muted" aria-hidden>
        {data.map((d) => <span key={d.month} className="flex-1 truncate text-center">{label(d.month)}</span>)}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted">{t("showTable")}</summary>
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">{t("salesByMonth")}</caption>
          <thead><tr><th className="text-start font-medium">{t("month")}</th><th className="text-end font-medium">{t("salesHt")}</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.month}><td>{label(d.month)}</td><td className="text-end tabular-nums" dir="ltr">{formatMoney(d.ht, locale)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
