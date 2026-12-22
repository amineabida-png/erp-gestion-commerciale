import { getTranslations } from "next-intl/server";
import { FileDown } from "lucide-react";
import { buttonClass } from "./button";

/** Opens the printable sheet in French or Arabic (the two languages of Moroccan commercial documents). */
export async function PdfLinks({ href }: { href: string }) {
  const t = await getTranslations("print");
  return (
    <span className="inline-flex gap-1">
      <a href={`${href}?lang=fr`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}><FileDown className="h-4 w-4" aria-hidden />{t("pdf")} FR</a>
      <a href={`${href}?lang=ar`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}><FileDown className="h-4 w-4" aria-hidden />{t("pdf")} عربي</a>
    </span>
  );
}
