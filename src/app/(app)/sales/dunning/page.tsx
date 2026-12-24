import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { BellRing } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listDunningSpec } from "@/modules/dunning/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { DunningForm } from "./dunning-form";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

export default async function DunningPage() {
  const ctx = await pageContext("/sales/dunning");
  const t = await getTranslations("dunning");
  const locale = (await getLocale()) as Locale;
  const rows = await loadForPage(listDunningSpec, {}, ctx);
  const canSend = ctx.permissions.has("sales.dunning.create");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {rows.length === 0 ? <EmptyState icon={<BellRing className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("customer")}</Th><Th className="text-end">{t("invoices")}</Th><Th className="text-end">{t("overdue")}</Th><Th className="text-end">{t("maxLate")}</Th><Th>{t("last")}</Th><Th /></Tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.customerId}>
                  <Td><Link href={`/customers/${r.customerId}`} className="text-accent hover:underline">{r.name}</Link>{r.code ? <span className="ms-2 text-xs text-muted" dir="ltr">{r.code}</span> : null}</Td>
                  <Td className="text-end tabular-nums">{r.invoices}</Td>
                  <Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(r.overdue, locale)}</Td>
                  <Td className="text-end tabular-nums">{t("days", { count: r.maxDaysLate })}</Td>
                  <Td>{r.last ? <Link href={`/sales/dunning/${r.last.id}`} className="hover:underline"><Badge tone={r.last.level === 3 ? "danger" : "warning"}>{t(`level_${r.last.level}`)}</Badge> <span className="text-xs text-muted">{formatDate(day(r.last.date), locale)}</span></Link> : <span className="text-sm text-muted">{t("never")}</span>}</Td>
                  <Td className="text-end">{canSend ? <DunningForm customerId={r.customerId} name={r.name} nextLevel={r.nextLevel} locale={locale} /> : null}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
