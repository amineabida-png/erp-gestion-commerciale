import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getVoucher } from "@/platform/admin/vouchers";
import { getPlatformSettings } from "@/platform/admin/settings";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { PrintButton } from "@/components/ui/print-button";

/** Printable "bon pour" (A4, browser print). */
export default async function VoucherPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const v = await getVoucher(id);
  if (!v) notFound();
  const t = await getTranslations("vouchers");
  const locale = (await getLocale()) as Locale;
  const settings = await getPlatformSettings();
  const plan = (() => { const m = v.planName as Record<string, string>; return m[locale] ?? m.fr; })();
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex justify-between gap-2 print:hidden">
        <Link href="/admin/vouchers" className="text-sm text-accent hover:underline">{t("backToList")}</Link>
        <PrintButton label={t("print")} />
      </div>
      <article className="rounded-lg border border-border bg-background p-8 print:border-0 print:p-0">
        <header className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <h1 className="text-2xl font-bold tracking-wide">{t("docTitle")}</h1>
          <div className="text-end text-sm">
            <p dir="ltr" className="font-mono font-semibold">{v.number}</p>
            <p className="text-muted">{formatDate(v.createdAt, locale)}</p>
          </div>
        </header>
        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3">
          <dt className="text-muted">{t("reason")}</dt><dd className="font-semibold">{v.reason}</dd>
          <dt className="text-muted">{t("clientName")}</dt><dd className="font-semibold">{v.clientName}</dd>
          <dt className="text-muted">{t("plan")}</dt><dd>{plan}</dd>
          <dt className="text-muted">{t("amountToPay")}</dt>
          <dd className="text-2xl font-bold tabular-nums">{formatMoney(v.amountMad.toFixed(2), locale)} <span className="text-sm font-normal text-muted">{t("ht")}</span></dd>
          <dt className="text-muted">{t("status")}</dt>
          <dd>{t(`status_${v.status}`)}{v.status === "PAID" && v.paidAt ? ` — ${formatDate(v.paidAt, locale)}${v.method ? ` (${t(`method_${v.method}`)}${v.reference ? ` · ${v.reference}` : ""})` : ""}` : ""}</dd>
        </dl>
        <section className="mt-8 border-t border-border pt-4 text-sm">
          <h2 className="mb-2 font-semibold">{t("howToPay")}</h2>
          <p className="text-muted">{t("methods")}</p>
          {settings?.paymentInstructions ? <p className="mt-2 whitespace-pre-line">{settings.paymentInstructions}</p> : null}
          {settings?.phone || settings?.email ? <p className="mt-2 text-muted" dir="ltr">{[settings.phone, settings.email].filter(Boolean).join(" · ")}</p> : null}
        </section>
        <p className="mt-8 text-xs text-muted">{t("notInvoice")}</p>
      </article>
    </div>
  );
}
