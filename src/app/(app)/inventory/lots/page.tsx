import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Tags } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listLotsSpec } from "@/modules/inventory/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-field";

const TONE = { expired: "danger", soon: "warning", ok: "success", none: "neutral" } as const;

export default async function LotsPage({ searchParams }: { searchParams: Promise<{ q?: string; stock?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/inventory/lots");
  const t = await getTranslations("inventory");
  const locale = (await getLocale()) as Locale;
  const q = (sp.q ?? "").slice(0, 60);
  const all = sp.stock === "all";
  const rows = await loadForPage(listLotsSpec, { q: q || undefined, stock: all ? "all" : undefined }, ctx);
  return (
    <>
      <PageHeader title={t("lotsTitle")} description={t("lotsDescription")} />
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/inventory/lots">
        <label className="grid gap-1 text-sm"><span>{t("searchLot")}</span><Input name="q" defaultValue={q} maxLength={60} dir="ltr" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="stock" value="all" defaultChecked={all} />{t("includeEmptyLots")}</label>
        <Button type="submit" variant="secondary">{t("show")}</Button>
      </form>
      {rows.length === 0 ? <EmptyState icon={<Tags className="h-8 w-8" />} title={t("noLotsTitle")} description={t("noLotsText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("lot")}</Th><Th>{t("product")}</Th><Th>{t("expiryDate")}</Th><Th className="text-end">{t("quantity")}</Th><Th>{t("byWarehouse")}</Th><Th /></Tr></thead>
            <tbody>
              {rows.map((l) => (
                <Tr key={l.lotId}>
                  <Td dir="ltr" className="font-mono text-sm">{l.number}</Td>
                  <Td><span dir="ltr" className="font-mono text-sm">{l.reference}</span> <span className="text-muted">{l.name}</span></Td>
                  <Td className="whitespace-nowrap">{l.expiryDate ? formatDate(l.expiryDate, locale) : "—"} <Badge tone={TONE[l.status]}>{t(`lotStatus_${l.status}`)}</Badge></Td>
                  <Td className="text-end tabular-nums" dir="ltr">{Number(l.quantity)}</Td>
                  <Td dir="ltr" className="text-sm">{l.byWarehouse.map((w) => `${w.code} : ${Number(w.quantity)}`).join(" · ") || "—"}</Td>
                  <Td className="text-end"><Link href={`/inventory/moves?lotId=${l.lotId}`} className="text-accent hover:underline">{t("traceability")}</Link></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
