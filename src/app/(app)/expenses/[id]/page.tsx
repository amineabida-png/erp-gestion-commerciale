import Link from "next/link";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getExpenseSpec } from "@/modules/expenses/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CancelWithReason } from "../../purchases/_components/cancel-with-reason";

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/expenses/${id}`);
  const t = await getTranslations("expenses");
  const tp = await getTranslations("payments");
  const locale = (await getLocale()) as Locale;
  const x = await loadForPage(getExpenseSpec, { id }, ctx);
  const canCancel = x.status === "VALIDATED" && ctx.permissions.has("expenses.expenses.cancel");
  const row = (label: string, value: React.ReactNode) => <div><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 text-sm">{value}</dd></div>;
  return (
    <>
      <PageHeader title={`${t("expense")} ${x.number}`} description={x.label} actions={canCancel ? <CancelWithReason kind="expense" id={x.id} number={x.number} /> : null} />
      <p className="mb-4 flex flex-wrap gap-3 text-sm">
        <Badge tone={x.status === "VALIDATED" ? "success" : "danger"}>{tp(`status_${x.status}`)}</Badge>
        <Link href="/expenses" className="text-accent hover:underline">{t("backToList")}</Link>
      </p>
      {x.status === "CANCELLED" ? (
        <p className="mb-4 flex items-start gap-2 rounded-md border border-danger/40 bg-danger-subtle p-3 text-sm text-danger" role="note">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{tp("cancelledOn", { date: x.cancelledAt ? formatDate(x.cancelledAt, locale) : "", reason: x.cancelReason ?? "" })}
        </p>
      ) : null}
      <Card>
        <CardBody>
          <dl className="grid gap-4 sm:grid-cols-3">
            {row(tp("date"), formatDate(x.date, locale, "UTC"))}
            {row(t("category"), `${t(`category_${x.category}`)} (${x.accountCode})`)}
            {row(t("payee"), x.payee ?? "—")}
            {row(tp("method"), <>{tp(`method_${x.method}`)}{x.reference ? <span dir="ltr"> · {x.reference}</span> : null}</>)}
            {row(t("amountHt"), <span dir="ltr">{formatMoney(x.amountHt, locale)}</span>)}
            {row(t("vatAmount"), <span dir="ltr">{formatMoney(x.vatAmount, locale)} ({Number(x.vatRate)} %){x.vatRecoverable ? "" : ` — ${t("vatNotRecoverable")}`}</span>)}
            {row(t("totalTtc"), <strong dir="ltr">{formatMoney(x.totalTtc, locale)}</strong>)}
          </dl>
          {x.cashLimitAcknowledged ? <p className="mt-4 text-sm text-warning">{t("cashLimitAcknowledged")}</p> : null}
        </CardBody>
      </Card>
      <AttachmentsCard ctx={ctx} target="expense" entityId={x.id} />
    </>
  );
}
