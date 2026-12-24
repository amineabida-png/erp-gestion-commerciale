import Link from "next/link";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { formatDate, formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getTransferSpec } from "@/modules/inventory/transfers";
import { cancelTransferAction, deleteTransferDraftAction, receiveTransferAction, shipTransferAction } from "@/modules/inventory/actions";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { TransferForm } from "../transfer-form";
import { transferFormData } from "../load";
import { TRANSFER_TONE } from "../status";

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/inventory/transfers/${id}`);
  const t = await getTranslations("inventory");
  const locale = (await getLocale()) as Locale;
  const tr = await loadForPage(getTransferSpec, { id }, ctx);
  const can = (a: "create" | "validate" | "cancel") => ctx.permissions.has(`inventory.transfers.${a}`);
  const editable = tr.status === "DRAFT" && can("create");
  const form = editable ? await transferFormData(ctx) : null;
  const costs = ctx.permissions.has("catalog.costs.view");
  return (
    <>
      <PageHeader
        title={tr.number ? t("transferTitle", { number: tr.number }) : t("transferDraftTitle")}
        description={`${tr.from} → ${tr.to} · ${formatDate(tr.date, locale)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {tr.status === "DRAFT" && can("validate") ? <ConfirmAction label={t("ship")} title={t("ship")} message={t("shipConfirm")} confirmLabel={t("ship")} variant="primary" action={shipTransferAction} payload={{ id }} successMessage={t("shipped")} /> : null}
            {tr.status === "SHIPPED" && can("validate") ? <ConfirmAction label={t("receive")} title={t("receive")} message={t("receiveConfirm")} confirmLabel={t("receive")} variant="primary" action={receiveTransferAction} payload={{ id }} successMessage={t("received")} /> : null}
            {tr.status === "SHIPPED" && can("cancel") ? <ConfirmAction label={t("cancelTransfer")} title={t("cancelTransfer")} message={t("cancelTransferConfirm")} confirmLabel={t("cancelTransfer")} variant="danger" action={cancelTransferAction} payload={{ id }} successMessage={t("transferCancelled")} /> : null}
            {editable ? <ConfirmAction label={t("deleteDraft")} title={t("deleteDraft")} message={t("deleteDraftConfirm")} confirmLabel={t("deleteDraft")} variant="danger" action={deleteTransferDraftAction} payload={{ id }} successMessage={t("draftDeleted")} /> : null}
          </div>
        }
      />
      <p className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Badge tone={TRANSFER_TONE[tr.status]}>{t(`transferStatus_${tr.status}`)}</Badge>
        {tr.shippedAt ? <span className="text-muted">{t("shippedAt", { date: formatDateTime(tr.shippedAt, locale) })}</span> : null}
        {tr.receivedAt ? <span className="text-muted">{t("receivedAt", { date: formatDateTime(tr.receivedAt, locale) })}</span> : null}
        {tr.cancelledAt ? <span className="text-muted">{t("cancelledAt", { date: formatDateTime(tr.cancelledAt, locale) })}</span> : null}
        <Link href="/inventory/transfers" className="text-accent hover:underline">{t("backToTransfers")}</Link>
      </p>
      {editable && form ? (
        <Card><CardBody>
          <TransferForm products={form.products} warehouses={form.settings.warehouses} lots={form.lots} mainId={form.settings.warehouseId!} today={casablancaToday().toISOString().slice(0, 10)}
            transfer={{ id: tr.id, fromWarehouseId: tr.fromWarehouseId, toWarehouseId: tr.toWarehouseId, date: tr.date.toISOString().slice(0, 10), notes: tr.notes, lines: tr.lines }} />
        </CardBody></Card>
      ) : (
        <Card className="overflow-x-auto">
          <CardHeader title={tr.moves.length ? t("transferMoves") : t("transferLines")} />
          <Table>
            <thead><Tr><Th>{t("product")}</Th><Th>{t("lot")}</Th><Th className="text-end">{t("quantity")}</Th>{costs && tr.moves.length ? <Th className="text-end">{t("value")}</Th> : null}</Tr></thead>
            <tbody>
              {tr.moves.length
                ? tr.moves.map((m, i) => <Tr key={i}><Td dir="ltr" className="font-mono text-sm">{m.reference}</Td><Td dir="ltr" className="font-mono text-sm">{m.lot ?? "—"}</Td><Td className="text-end tabular-nums" dir="ltr">{Number(m.quantity)}</Td>{costs ? <Td className="text-end tabular-nums" dir="ltr">{formatMoney(m.value!, locale)}</Td> : null}</Tr>)
                : tr.lines.map((l, i) => <Tr key={i}><Td><span dir="ltr" className="font-mono text-sm">{l.reference}</span> <span className="text-muted">{l.name}</span></Td><Td dir="ltr" className="font-mono text-sm">{l.lot ?? "—"}</Td><Td className="text-end tabular-nums" dir="ltr">{Number(l.quantity)}</Td></Tr>)}
            </tbody>
          </Table>
          {tr.notes ? <CardBody><p className="text-sm text-muted">{tr.notes}</p></CardBody> : null}
        </Card>
      )}
      <AttachmentsCard ctx={ctx} target="stock-transfer" entityId={tr.id} />
    </>
  );
}
