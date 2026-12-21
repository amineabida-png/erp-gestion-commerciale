import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listFiscalYearsSpec } from "@/modules/settings/fiscal-years/specs";
import { listSequencesSpec } from "@/modules/settings/sequences/specs";
import { formatNumber } from "@/platform/sequences/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { SequenceFormatForm } from "./sequence-form";

export default async function SequencesPage({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const ctx = await pageContext();
  const t = await getTranslations("sequences");
  const years = ctx.permissions.has("settings.fiscal_years.view") ? await loadForPage(listFiscalYearsSpec, {}, ctx) : [];
  const { fy } = await searchParams;
  const selected = years.find((y) => y.id === fy) ?? years.find((y) => y.status === "OPEN") ?? years[0];
  const rows = selected ? await loadForPage(listSequencesSpec, { fiscalYearId: selected.id }, ctx) : [];
  const canEdit = ctx.permissions.has("settings.sequences.update");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label={t("fiscalYear")}>
        {years.map((y) => (
          <Link key={y.id} href={`/settings/sequences?fy=${y.id}`} role="tab" aria-selected={y.id === selected?.id}
            className={cn("rounded-md border px-3 py-1.5 text-sm", y.id === selected?.id ? "border-accent bg-accent-subtle text-accent" : "border-border bg-background text-muted hover:text-foreground")}>
            {y.code}
          </Link>
        ))}
      </div>
      <Card>
        <Table>
          <thead><tr><Th>{t("docType")}</Th><Th>{t("format")}</Th><Th>{t("preview")}</Th><Th>{t("next")}</Th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <Tr key={s.id}>
                <Td className="font-medium">{t(`docTypes.${s.docType}`)}</Td>
                <Td>{canEdit && s.nextValue === 1 ? <SequenceFormatForm id={s.id} format={s.format} /> : <code dir="ltr" className="text-xs">{s.format}</code>}</Td>
                <Td><code dir="ltr" className="text-xs">{formatNumber(s.format, { seq: s.nextValue, date: new Date(), branchCode: "CAS" })}</code></Td>
                <Td>{s.nextValue > 1 ? <Badge tone="warning">{t("locked")}</Badge> : <span dir="ltr">{s.nextValue}</span>}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        <p className="border-t border-border px-5 py-3 text-xs text-muted">{t("formatHelp")}</p>
      </Card>
    </>
  );
}
