import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Banknote } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listRegistersSpec, listSessionsSpec } from "@/modules/cash/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { releaseDeviceAction } from "@/modules/pos/actions";
import { NewRegister, OpenSession, RegisterEdit } from "./register-forms";

export default async function CashPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/cash");
  const t = await getTranslations("cash");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const registers = await loadForPage(listRegistersSpec, {}, ctx);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const canSessions = ctx.permissions.has("cash.sessions.view");
  const history = canSessions ? await loadForPage(listSessionsSpec, { page }, ctx) : null;
  const pages = history ? Math.max(1, Math.ceil(history.total / 25)) : 1;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={ctx.permissions.has("cash.registers.create") ? <NewRegister /> : null} />
      {registers.length === 0 ? (
        <EmptyState icon={<Banknote className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} />
      ) : (
        <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {registers.map((r) => (
            <Card key={r.id}>
              <CardHeader
                title={<span><span dir="ltr" className="font-mono">{r.code}</span> — {r.name}</span>}
                description={r.active ? undefined : t("archived")}
                actions={ctx.permissions.has("cash.registers.update") ? <RegisterEdit id={r.id} name={r.name} active={r.active} offlineAllowed={r.offlineAllowed} /> : null}
              />
              <div className="space-y-3 px-5 py-4 text-sm">
                {r.offlineAllowed ? <p><Badge tone="info">{t("offlineBadge")}</Badge></p> : null}
                {r.openSession ? (
                  <>
                    <p><Badge tone="success">{t("open")}</Badge> <span className="text-muted">{t("openedAt", { date: formatDateTime(r.openSession.openedAt, locale) })}</span></p>
                    <p className="text-lg font-semibold tabular-nums" dir="ltr">{formatMoney(r.openSession.expectedAmount, locale)}</p>
                    <p className="text-muted">{t("expectedHelp")}</p>
                    {canSessions ? <Link href={`/cash/sessions/${r.openSession.id}`} className="text-accent hover:underline">{t("manageSession")}</Link> : null}
                    {r.openSession.deviceBound ? (
                      <div className="space-y-2 rounded-md bg-muted-subtle p-3">
                        <p>{t("deviceBound")}</p>
                        {ctx.permissions.has("cash.sessions.update") ? (
                          <ConfirmAction label={t("releaseDevice")} title={t("releaseTitle")} message={t("releaseText")} confirmLabel={t("releaseDevice")} action={releaseDeviceAction} payload={{ sessionId: r.openSession.id }} successMessage={t("released")} />
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <p><Badge>{t("closed")}</Badge></p>
                    {r.active && ctx.permissions.has("cash.sessions.create") ? <OpenSession registerId={r.id} label={r.code} /> : null}
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {history && history.total > 0 ? (
        <Card className="overflow-x-auto">
          <CardHeader title={t("history")} />
          <Table>
            <thead><Tr><Th>{t("register")}</Th><Th>{t("openedOn")}</Th><Th>{t("closedOn")}</Th><Th className="text-end">{t("openingAmount")}</Th><Th className="text-end">{t("difference")}</Th><Th>{tc("status")}</Th></Tr></thead>
            <tbody>
              {history.rows.map((s) => (
                <Tr key={s.id}>
                  <Td><Link href={`/cash/sessions/${s.id}`} className="font-mono text-accent hover:underline" dir="ltr">{s.registerCode}</Link></Td>
                  <Td>{formatDateTime(s.openedAt, locale)}</Td>
                  <Td>{s.closedAt ? formatDateTime(s.closedAt, locale) : "—"}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{formatMoney(s.openingAmount, locale)}</Td>
                  <Td className={`text-end tabular-nums ${s.difference && Number(s.difference) !== 0 ? "text-danger" : ""}`} dir="ltr">{s.difference ? formatMoney(s.difference, locale) : "—"}</Td>
                  <Td><Badge tone={s.status === "OPEN" ? "success" : "neutral"}>{t(s.status === "OPEN" ? "open" : "closed")}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={`/cash?page=${page - 1}`} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={`/cash?page=${page + 1}`} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      ) : null}
    </>
  );
}
