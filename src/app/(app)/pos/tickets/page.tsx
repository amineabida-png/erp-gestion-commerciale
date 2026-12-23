import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Receipt, ScanBarcode } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listPosRegistersSpec, listTicketsSpec } from "@/modules/pos/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";

const isoDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ registerId?: string; from?: string; to?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/pos/tickets");
  const t = await getTranslations("pos");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const canSell = ctx.permissions.has("pos.tickets.create");
  const registers = canSell ? await loadForPage(listPosRegistersSpec, {}, ctx) : [];
  const registerId = registers.find((r) => r.id === sp.registerId)?.id;
  const from = isoDay(sp.from);
  const to = isoDay(sp.to);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listTicketsSpec, { registerId, from, to, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/pos/tickets?${new URLSearchParams({ ...(registerId ? { registerId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader title={t("tickets")} description={t("ticketsDescription")}
        actions={canSell ? <Link href="/pos" className={buttonClass()}><ScanBarcode className="h-4 w-4" aria-hidden />{t("openPos")}</Link> : null} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        {registers.length ? (
          <Select name="registerId" defaultValue={registerId ?? ""} aria-label={t("register")} className="max-w-56">
            <option value="">{t("allRegisters")}</option>
            {registers.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.name}</option>)}
          </Select>
        ) : null}
        <label className="text-sm">{t("from")} <Input type="date" name="from" defaultValue={from} className="w-44" /></label>
        <label className="text-sm">{t("to")} <Input type="date" name="to" defaultValue={to} className="w-44" /></label>
        <Button type="submit" variant="secondary">{t("filter")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<Receipt className="h-8 w-8" />} title={t("emptyTickets")} description={t("emptyTicketsText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("number")}</Th><Th>{t("date")}</Th><Th>{t("register")}</Th><Th className="text-end">{t("total")}</Th><Th>{t("payment")}</Th><Th>{t("invoice")}</Th><Th>{tc("status")}</Th></Tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`/pos/tickets/${r.id}`} className="font-medium text-accent hover:underline" dir="ltr">{r.number}</Link>{r.offline ? <span className="ms-2 text-xs text-muted">{t("offlineMade")}</span> : null}</Td>
                  <Td className="whitespace-nowrap">{formatDateTime(r.soldAt, locale)}</Td>
                  <Td><bdi dir="ltr" className="font-mono">{r.registerCode}</bdi></Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(r.totalTtc, locale)}</Td>
                  <Td>{[Number(r.cashAmount) ? t("cash") : null, Number(r.cardAmount) ? t("card") : null].filter(Boolean).join(" + ")}</Td>
                  <Td>{r.invoiceNumber ? <bdi dir="ltr">{r.invoiceNumber}</bdi> : "—"}</Td>
                  <Td><Badge tone={r.status === "VALIDATED" ? "success" : "danger"}>{t(`status_${r.status}`)}</Badge></Td>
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
