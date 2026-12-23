import Link from "next/link";
import Decimal from "decimal.js";
import { getLocale, getTranslations } from "next-intl/server";
import { Boxes } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getStockSettingsSpec, listStockSpec, stockProductsSpec } from "@/modules/inventory/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { listStockShortagesSpec } from "@/modules/pos/specs";
import { resolveShortageAction } from "@/modules/pos/actions";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { AdjustStock, StockEntry, WarehouseSetting } from "./stock-forms";

const qty = (v: string, locale: Locale) => new Intl.NumberFormat(locale === "ar" ? "ar-MA-u-nu-latn" : `${locale}-MA`, { maximumFractionDigits: 3 }).format(Number(v));

export default async function InventoryPage() {
  const ctx = await pageContext("/inventory");
  const t = await getTranslations("inventory");
  const tu = await getTranslations("units");
  const locale = (await getLocale()) as Locale;
  const settings = await loadForPage(getStockSettingsSpec, {}, ctx);
  const rows = await loadForPage(listStockSpec, {}, ctx);
  const canCreate = ctx.permissions.has("inventory.stock.create");
  const products = settings.warehouseId && canCreate ? await loadForPage(stockProductsSpec, {}, ctx) : [];
  const costs = ctx.permissions.has("catalog.costs.view");
  const shortages = await loadForPage(listStockShortagesSpec, {}, ctx);
  const tp = await getTranslations("pos");
  const total = rows.reduce((a, r) => a.plus(r.value ?? 0), new Decimal(0));
  const warehouse = settings.warehouses.find((w) => w.id === settings.warehouseId);
  return (
    <>
      <PageHeader
        title={t("title")} description={t("description")}
        actions={settings.warehouseId && canCreate && products.length ? <div className="flex flex-wrap gap-2"><StockEntry products={products} /><AdjustStock products={products} /></div> : null}
      />
      <p className="mb-4 text-sm"><Link href="/inventory/moves" className="text-accent hover:underline">{t("seeMoves")}</Link></p>
      {!settings.warehouseId ? (
        <Card className="mb-4">
          <CardHeader title={t("setupTitle")} description={t("setupHelp")} />
          <CardBody>
            {ctx.permissions.has("inventory.stock.update") ? (
              settings.warehouses.length ? <WarehouseSetting warehouses={settings.warehouses} /> : <p className="text-sm text-muted">{t.rich("noWarehouse", { link: (c) => <Link href="/settings/warehouses" className="text-accent hover:underline">{c}</Link> })}</p>
            ) : <p className="text-sm text-muted">{t("setupAskAdmin")}</p>}
          </CardBody>
        </Card>
      ) : null}
      {settings.warehouseId ? (
        rows.length === 0 ? (
          <EmptyState icon={<Boxes className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} />
        ) : (
          <Card className="overflow-x-auto">
            <CardHeader title={t("levelsTitle", { warehouse: warehouse ? `${warehouse.code} — ${warehouse.name}` : "" })} description={costs ? t("cmupHelp") : undefined} />
            <Table>
              <thead><Tr><Th>{t("reference")}</Th><Th>{t("product")}</Th><Th className="text-end">{t("quantity")}</Th>{costs ? <><Th className="text-end">{t("unitCost")}</Th><Th className="text-end">{t("value")}</Th></> : null}</Tr></thead>
              <tbody>
                {rows.map((r) => (
                  <Tr key={r.productId}>
                    <Td dir="ltr" className="font-mono text-sm"><Link href={`/inventory/moves?productId=${r.productId}`} className="text-accent hover:underline">{r.reference}</Link></Td>
                    <Td>{r.name}</Td>
                    <Td className={`text-end tabular-nums ${Number(r.quantity) === 0 ? "text-muted" : ""}`} dir="ltr">{qty(r.quantity, locale)} {tu(r.unit)}</Td>
                    {costs ? <><Td className="text-end tabular-nums" dir="ltr">{formatMoney(new Decimal(r.unitCost!).toDecimalPlaces(2), locale)}</Td><Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.value!, locale)}</Td></> : null}
                  </Tr>
                ))}
              </tbody>
              {costs ? <tfoot><Tr><Td colSpan={4} className="font-semibold">{t("totalValue")}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(total.toFixed(2), locale)}</Td></Tr></tfoot> : null}
            </Table>
          </Card>
        )
      ) : null}
      {shortages.length ? (
        <Card className="mt-6 overflow-x-auto">
          <CardHeader title={tp("shortageTitle")} description={tp("shortageText")} />
          <Table>
            <thead><Tr><Th>{tp("ticket")}</Th><Th>{tp("date")}</Th><Th>{tp("reference")}</Th><Th>{tp("designation")}</Th><Th className="text-end">{tp("shortageQty")}</Th><Th /></Tr></thead>
            <tbody>
              {shortages.map((r) => (
                <Tr key={r.lineId}>
                  <Td><Link href={`/pos/tickets/${r.ticketId}`} className="text-accent hover:underline" dir="ltr">{r.ticketNumber}</Link></Td>
                  <Td className="whitespace-nowrap">{formatDateTime(r.soldAt, locale)}</Td>
                  <Td dir="ltr" className="font-mono text-sm">{r.reference}</Td>
                  <Td>{r.description}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{qty(r.shortage, locale)}</Td>
                  <Td className="text-end">{ctx.permissions.has("inventory.stock.update") ? <ConfirmAction label={tp("shortageResolve")} title={tp("shortageResolve")} message={tp("shortageResolveText")} confirmLabel={tp("shortageResolve")} action={resolveShortageAction} payload={{ lineId: r.lineId }} successMessage={tp("shortageResolved")} /> : null}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </>
  );
}
