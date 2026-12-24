import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeftRight, Plus } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listTransfersSpec } from "@/modules/inventory/transfers";
import { getStockSettingsSpec } from "@/modules/inventory/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { TRANSFER_TONE } from "./status";

export default async function TransfersPage() {
  const ctx = await pageContext("/inventory/transfers");
  const t = await getTranslations("inventory");
  const locale = (await getLocale()) as Locale;
  const rows = await loadForPage(listTransfersSpec, {}, ctx);
  const settings = await loadForPage(getStockSettingsSpec, {}, ctx);
  const canCreate = ctx.permissions.has("inventory.transfers.create") && Boolean(settings.warehouseId) && settings.warehouses.length > 1;
  return (
    <>
      <PageHeader
        title={t("transfersTitle")} description={t("transfersDescription")}
        actions={canCreate ? <Link href="/inventory/transfers/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-medium text-on-accent hover:opacity-90"><Plus className="h-4 w-4" aria-hidden />{t("newTransfer")}</Link> : null}
      />
      {!settings.warehouseId || settings.warehouses.length < 2 ? <p className="mb-4 text-sm text-muted">{t("transfersNeedTwo")}</p> : null}
      {rows.length === 0 ? <EmptyState icon={<ArrowLeftRight className="h-8 w-8" />} title={t("noTransfersTitle")} description={t("noTransfersText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("number")}</Th><Th>{t("date")}</Th><Th>{t("fromWarehouse")}</Th><Th>{t("toWarehouse")}</Th><Th className="text-end">{t("linesCount")}</Th><Th>{t("status")}</Th></Tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`/inventory/transfers/${r.id}`} className="font-mono text-sm text-accent hover:underline" dir="ltr">{r.number ?? t("draft")}</Link></Td>
                  <Td className="whitespace-nowrap">{formatDate(r.date, locale)}</Td>
                  <Td>{r.from}</Td>
                  <Td>{r.to}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{r.lines}</Td>
                  <Td><Badge tone={TRANSFER_TONE[r.status]}>{t(`transferStatus_${r.status}`)}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
