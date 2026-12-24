import Link from "next/link";
import Decimal from "decimal.js";
import { getLocale, getTranslations } from "next-intl/server";
import { Boxes } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getStockSettingsSpec, listStockSpec, listLotChoicesSpec, getStockOverviewSpec, stockProductsSpec } from "@/modules/inventory/specs";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { listStockShortagesSpec } from "@/modules/pos/specs";
import { resolveShortageAction } from "@/modules/pos/actions";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { AdjustStock, StockEntry, WarehouseSetting } from "./stock-forms";

const qty = (v: string, locale: Locale) => new Intl.NumberFormat(locale === "ar" ? "ar-MA-u-nu-latn" : `${locale}-MA`, { maximumFractionDigits: 3 }).format(Number(v));

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ warehouseId?: string; alerts?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/inventory");
  const t = await getTranslations("inventory");
  const tu = await getTranslations("units");
  const locale = (await getLocale()) as Locale;
  const settings = await loadForPage(getStockSettingsSpec, {}, ctx);
  const warehouseId = settings.warehouses.some((w) => w.id === sp.warehouseId) ? sp.warehouseId : undefined;
  const alerts = sp.alerts === "1";
  const rows = await loadForPage(listStockSpec, { warehouseId, alerts: alerts ? "1" : undefined }, ctx);
  const overview = await loadForPage(getStockOverviewSpec, {}, ctx);
  const canCreate = ctx.permissions.has("inventory.stock.create");
  const products = settings.warehouseId && canCreate ? await loadForPage(stockProductsSpec, {}, ctx) : [];
  const tracked = products.filter((p) => p.tracking !== "NONE").map((p) => p.id);
  const lots = tracked.length ? await loadForPage(listLotChoicesSpec, { productIds: tracked }, ctx) : [];
  const costs = ctx.permissions.has("catalog.costs.view");
  const shortages = await loadForPage(listStockShortagesSpec, {}, ctx);
  const tp = await getTranslations("pos");
  const total = rows.reduce((a, r) => a.plus(r.value ?? 0), new Decimal(0));
  const warehouse = settings.warehouses.find((w) => w.id === (warehouseId ?? settings.warehouseId));
  const many = settings.warehouses.length > 1;
  const link = (q: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => Boolean(e[1])));
    return u.size ? `/inventory?${u}` : "/inventory";
  };
  return (
    <>
      <PageHeader
        title={t("title")} description={t("description")}
        actions={settings.warehouseId && canCreate && products.length ? <div className="flex flex-wrap gap-2"><StockEntry products={products} warehouses={settings.warehouses} mainId={settings.warehouseId} /><AdjustStock products={products} warehouses={settings.warehouses} mainId={settings.warehouseId} lots={lots} /></div> : null}
      />
      {settings.warehouseId && overview.belowMin > 0 && !alerts ? (
        <p role="status" className="mb-4 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">
          {t("belowMinBanner", { count: overview.belowMin })} <Link href={link({ alerts: "1" })} className="font-medium underline">{t("seeAlerts")}</Link>
        </p>
      ) : null}
      {settings.warehouseId && many ? (
        <Card className="mb-4 overflow-x-auto">
          <CardHeader title={t("byWarehouseTitle")} description={t("byWarehouseHelp")} />
          <Table>
            <thead><Tr><Th>{t("warehouseCol")}</Th><Th className="text-end">{t("productsInStock")}</Th>{costs ? <Th className="text-end">{t("value")}</Th> : null}</Tr></thead>
            <tbody>
              {overview.warehouses.map((w) => (
                <Tr key={w.warehouseId}>
                  <Td><Link href={link({ warehouseId: w.warehouseId })} className="text-accent hover:underline">{w.code} — {w.name}</Link>{w.main ? <Badge className="ms-2">{t("mainWarehouse")}</Badge> : null}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{w.products}</Td>
                  {costs ? <Td className="text-end tabular-nums" dir="ltr">{formatMoney(w.value!, locale)}</Td> : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
      {settings.warehouseId ? (
        <nav aria-label={t("filtersLabel")} className="mb-4 flex flex-wrap gap-2 text-sm">
          {many ? (
            <>
              <Link href={link({ alerts: alerts ? "1" : undefined })} aria-current={!warehouseId ? "page" : undefined} className={`rounded-full border px-3 py-1 ${!warehouseId ? "border-accent text-foreground" : "border-border text-muted"}`}>{t("allWarehouses")}</Link>
              {settings.warehouses.map((w) => <Link key={w.id} href={link({ warehouseId: w.id, alerts: alerts ? "1" : undefined })} aria-current={warehouseId === w.id ? "page" : undefined} className={`rounded-full border px-3 py-1 ${warehouseId === w.id ? "border-accent text-foreground" : "border-border text-muted"}`}>{w.code}</Link>)}
            </>
          ) : null}
          <Link href={link({ warehouseId, alerts: alerts ? undefined : "1" })} aria-current={alerts ? "page" : undefined} className={`rounded-full border px-3 py-1 ${alerts ? "border-accent text-foreground" : "border-border text-muted"}`}>{t("onlyAlerts")}</Link>
        </nav>
      ) : null}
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
          alerts ? <EmptyState icon={<Boxes className="h-8 w-8" />} title={t("noAlertsTitle")} description={t("noAlertsText")} />
            : <EmptyState icon={<Boxes className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} />
        ) : (
          <Card className="overflow-x-auto">
            <CardHeader title={alerts ? t("alertsTitle") : many && !warehouseId ? t("levelsAllTitle") : t("levelsTitle", { warehouse: warehouse ? `${warehouse.code} — ${warehouse.name}` : "" })} description={alerts ? t("alertsHelp") : costs ? t("cmupHelp") : undefined} />
            <Table>
              <thead><Tr><Th>{t("reference")}</Th><Th>{t("product")}</Th><Th className="text-end">{t("quantity")}</Th><Th className="text-end">{t("minStock")}</Th>{costs ? <><Th className="text-end">{t("unitCost")}</Th><Th className="text-end">{t("value")}</Th></> : null}</Tr></thead>
              <tbody>
                {rows.map((r) => (
                  <Tr key={r.productId}>
                    <Td dir="ltr" className="font-mono text-sm"><Link href={`/inventory/moves?productId=${r.productId}`} className="text-accent hover:underline">{r.reference}</Link></Td>
                    <Td>{r.name}</Td>
                    <Td className={`text-end tabular-nums ${Number(r.quantity) === 0 ? "text-muted" : ""}`} dir="ltr">{qty(r.quantity, locale)} {tu(r.unit)}</Td>
                    <Td className="text-end tabular-nums" dir="ltr">{r.minStock !== null ? qty(r.minStock, locale) : "—"}{r.belowMin ? <Badge tone="warning" className="ms-2">{t("belowMin")}</Badge> : null}</Td>
                    {costs ? <><Td className="text-end tabular-nums" dir="ltr">{formatMoney(new Decimal(r.unitCost!).toDecimalPlaces(2), locale)}</Td><Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.value!, locale)}</Td></> : null}
                  </Tr>
                ))}
              </tbody>
              {costs ? <tfoot><Tr><Td colSpan={5} className="font-semibold">{t("totalValue")}</Td><Td className="text-end font-semibold tabular-nums" dir="ltr">{formatMoney(total.toFixed(2), locale)}</Td></Tr></tfoot> : null}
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
