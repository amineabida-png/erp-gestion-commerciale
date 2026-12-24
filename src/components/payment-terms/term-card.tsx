import { getLocale, getTranslations } from "next-intl/server";
import { formatDateTime } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import type { TermView } from "@/modules/payment-terms/terms";
import { Badge } from "@/components/ui/badge";
import { TermDecision } from "./term-decision";

const TONE = { PENDING: "warning", VALIDATED: "success", REJECTED: "danger" } as const;

/** State of the payment term on a customer or supplier record, with the decision buttons for a convention to check. */
export async function PaymentTermState({ term, target, id, canDecide }: { term: TermView; target: "customer" | "supplier"; id: string; canDecide: boolean }) {
  const t = await getTranslations("paymentTerms");
  const locale = (await getLocale()) as Locale;
  const daysLabel = term.days === 0 ? t("cash") : t("daysValue", { count: term.days });
  if (term.mode === "LEGAL") {
    return (
      <div className="space-y-1">
        <span>{daysLabel}</span>
        {term.days > 60 ? <p className="text-sm text-warning">{t("legacyOver", { effective: term.effectiveDays })}</p> : null}
      </div>
    );
  }
  return (
    <div className="space-y-1 text-sm">
      <p className="text-base">{daysLabel} {term.status ? <Badge tone={TONE[term.status]}>{t(`status_${term.mode}_${term.status}`)}</Badge> : null}</p>
      {term.effectiveDays !== term.days ? <p className="text-warning">{t("applied", { days: term.effectiveDays })}</p> : null}
      <p className="text-muted">{t(term.mode === "DECLARED" ? "declaredBy" : "sentBy", { name: term.declaredBy ?? "—", date: term.declaredAt ? formatDateTime(term.declaredAt, locale) : "—" })}</p>
      {term.decidedBy ? <p className="text-muted">{t("decidedBy", { name: term.decidedBy, date: term.decidedAt ? formatDateTime(term.decidedAt, locale) : "—" })}</p> : null}
      {term.attachmentId ? <a href={`/attachments/${target}/${term.attachmentId}?inline=1`} target="_blank" rel="noopener" className="text-accent hover:underline">{t("seeConvention")}</a> : null}
      {canDecide && term.mode === "DOCUMENT" && term.status === "PENDING" ? <TermDecision target={target} id={id} /> : null}
    </div>
  );
}
