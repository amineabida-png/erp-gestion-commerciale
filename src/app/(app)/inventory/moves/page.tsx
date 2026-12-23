import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listMovesSpec } from "@/modules/inventory/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";

export default async function MovesPage({ searchParams }: { searchParams: Promise<{ productId?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/inventory/moves");
  const t = await getTranslations("inventory");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const productId = /^[0-9a-f-]{36}$/.test(sp.productId ?? "") ? sp.productId : undefined;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listMovesSpec, { productId, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/inventory/moves?${new URLSearchParams({ ...(productId ? { productId } : {}), page: String(p) })}`;
  const costs = ctx.permissions.has("catalog.costs.view");
  return (
    <>
      <PageHeader title={t("movesTitle")} description={t("movesDescription")} />
      <p className="mb-4 flex gap-4 text-sm">
        <Link href="/inventory" className="text-accent hover:underline">{t("backToStock")}</Link>
        {productId ? <Link href="/inventory/moves" className="text-accent hover:underline">{t("allProducts")}</Link> : null}
      </p>
      {rows.length === 0 ? <EmptyState title={t("noMoves")} description={t("noMovesText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("when")}</Th><Th>{t("product")}</Th><Th>{t("kind")}</Th><Th>{t("label")}</Th><Th className="text-end">{t("in")}</Th><Th className="text-end">{t("out")}</Th>{costs ? <Th className="text-end">{t("value")}</Th> : null}<Th className="text-end">{t("after")}</Th></Tr></thead>
            <tbody>
              {rows.map((m) => (
                <Tr key={m.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(m.createdAt, locale)}</Td>
                  <Td><span dir="ltr" className="font-mono text-sm">{m.reference}</span> <span className="text-muted">{m.name}</span></Td>
                  <Td>{t(`kind_${m.kind}`)}</Td>
                  <Td>{m.salesDocumentId || m.purchaseDocumentId ? <Link href={m.salesDocumentId ? `/sales/deliveries/${m.salesDocumentId}` : `/purchases/receipts/${m.purchaseDocumentId}`} className="text-accent hover:underline">{m.label}</Link> : m.label}{m.moveReference ? <span className="text-muted" dir="ltr"> · {m.moveReference}</span> : null}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m.entry ? Number(m.quantity) : ""}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{m.entry ? "" : Number(m.quantity)}</Td>
                  {costs ? <Td className="text-end tabular-nums" dir="ltr">{formatMoney(m.value!, locale)}</Td> : null}
                  <Td className="text-end tabular-nums" dir="ltr">{Number(m.quantityAfter)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      )}
    </>
  );
}
