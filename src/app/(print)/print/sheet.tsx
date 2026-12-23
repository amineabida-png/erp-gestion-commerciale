import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PrintButton } from "@/components/ui/print-button";
import type { Locale } from "@/platform/i18n/config";

export const PRINT_LOCALES = ["fr", "ar", "en"] as const;
export const printLocale = (v?: string): Locale => (PRINT_LOCALES as readonly string[]).includes(v ?? "") ? (v as Locale) : "fr";

/**
 * Toolbar (screen only) + the A4 sheet in the document's language, which may differ from the interface language:
 * a French-speaking user can issue an Arabic invoice.
 */
export async function Sheet({ lang, path, back, children }: { lang: Locale; path: string; back: string; children: React.ReactNode }) {
  const t = await getTranslations("print");
  return (
    <>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-2 text-sm print:hidden">
        <Link href={back} className="text-accent hover:underline">{t("back")}</Link>
        <span className="text-muted">{t("language")}</span>
        <nav className="flex gap-1" aria-label={t("language")}>
          {PRINT_LOCALES.map((l) => (
            <Link key={l} href={`${path}?lang=${l}`} aria-current={l === lang ? "true" : undefined}
              className={`rounded px-2 py-1 ${l === lang ? "bg-accent text-on-accent" : "hover:bg-muted-subtle"}`}>{t(`lang_${l}`)}</Link>
          ))}
        </nav>
        <span className="ms-auto text-muted">{t("pdfHelp")}</span>
        <PrintButton label={t("printPdf")} />
      </div>
      <main lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}
        className={`sheet mx-auto w-full max-w-[210mm] bg-white p-4 text-[12px] leading-snug text-black sm:my-6 sm:min-h-[297mm] sm:p-[12mm] sm:shadow ${lang === "ar" ? "font-[family-name:var(--font-plex-arabic)]" : ""}`}>
        {children}
      </main>
    </>
  );
}

export function Party({ title, lines }: { title: string; lines: React.ReactNode[] }) {
  return (
    <section className="rounded border border-neutral-300 p-3">
      <h2 className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-600">{title}</h2>
      {lines.filter(Boolean).map((l, i) => <p key={i} className={i === 0 ? "font-semibold" : ""}><bdi>{l}</bdi></p>)}
    </section>
  );
}

/** Identifier inside RTL text: kept left-to-right so the digits are never reordered. */
export const Ltr = ({ children }: { children: React.ReactNode }) => <bdi dir="ltr">{children}</bdi>;
