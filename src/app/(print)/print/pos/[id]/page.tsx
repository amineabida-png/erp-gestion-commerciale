import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getTicketSpec } from "@/modules/pos/specs";
import { TicketReceipt } from "@/components/pos/ticket-receipt";
import { PrintButton } from "@/components/ui/print-button";
import { PRINT_LOCALES, printLocale } from "../../sheet";

/** Till ticket reprint, 80 mm (receipt printers), in the language chosen for the ticket. */
export default async function PrintTicket({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { id } = await params;
  const lang = printLocale((await searchParams).lang);
  const ctx = await pageContext(`/print/pos/${id}`);
  const t = await loadForPage(getTicketSpec, { id }, ctx);
  const tp = await getTranslations("print");
  const tr = await getTranslations({ locale: lang, namespace: "pos" });
  return (
    <>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-2 text-sm print:hidden">
        <Link href={`/pos/tickets/${id}`} className="text-accent hover:underline">{tp("back")}</Link>
        <span className="text-muted">{tp("language")}</span>
        <nav className="flex gap-1" aria-label={tp("language")}>
          {PRINT_LOCALES.map((l) => (
            <Link key={l} href={`/print/pos/${id}?lang=${l}`} aria-current={l === lang ? "true" : undefined}
              className={`rounded px-2 py-1 ${l === lang ? "bg-accent text-on-accent" : "hover:bg-muted-subtle"}`}>{tp(`lang_${l}`)}</Link>
          ))}
        </nav>
        <span className="ms-auto"><PrintButton label={tp("printPdf")} /></span>
      </div>
      <main className="receipt my-6" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
        <TicketReceipt locale={lang} tr={(k, v) => tr(k, v)} ticket={{ ...t, registerCode: t.register.code }} />
      </main>
    </>
  );
}
