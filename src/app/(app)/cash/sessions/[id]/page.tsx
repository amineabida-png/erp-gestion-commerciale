import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime, formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { getSessionSpec, INFLOWS } from "@/modules/cash/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { PrintButton } from "@/components/ui/print-button";
import { AddMovement, CloseSession } from "./session-forms";

// Same direction as the expected-cash computation: anything not an inflow leaves the till.
const isOut = (kind: (typeof INFLOWS)[number]) => !INFLOWS.includes(kind);

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/cash/sessions/${id}`);
  const t = await getTranslations("cash");
  const locale = (await getLocale()) as Locale;
  const s = await loadForPage(getSessionSpec, { id }, ctx);
  const canUpdate = s.status === "OPEN" && ctx.permissions.has("cash.sessions.update");
  return (
    <>
      <PageHeader
        title={t("sessionTitle", { code: s.register.code })}
        description={s.register.name}
        actions={<div className="flex flex-wrap gap-2 print:hidden"><PrintButton label={t("print")} />{canUpdate ? <><AddMovement sessionId={s.id} /><CloseSession sessionId={s.id} expected={s.expectedAmount} /></> : null}</div>}
      />
      <p className="mb-4 flex gap-3 text-sm print:hidden">
        <Badge tone={s.status === "OPEN" ? "success" : "neutral"}>{t(s.status === "OPEN" ? "open" : "closed")}</Badge>
        <Link href="/cash" className="text-accent hover:underline">{t("backToCash")}</Link>
      </p>
      <Card className="mb-4">
        <CardBody>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted">{t("openedOn")}</dt><dd>{formatDateTime(s.openedAt, locale)}{s.openedBy ? ` · ${s.openedBy}` : ""}</dd></div>
            <div><dt className="text-muted">{t("openingAmount")}</dt><dd className="tabular-nums" dir="ltr">{formatMoney(s.openingAmount, locale)}</dd></div>
            <div><dt className="text-muted">{t("expected")}</dt><dd className="font-semibold tabular-nums" dir="ltr">{formatMoney(s.expectedAmount, locale)}</dd></div>
            {s.closedAt ? (
              <>
                <div><dt className="text-muted">{t("closedOn")}</dt><dd>{formatDateTime(s.closedAt, locale)}{s.closedBy ? ` · ${s.closedBy}` : ""}</dd></div>
                <div><dt className="text-muted">{t("counted")}</dt><dd className="tabular-nums" dir="ltr">{s.countedAmount ? formatMoney(s.countedAmount, locale) : "—"}</dd></div>
                <div><dt className="text-muted">{t("difference")}</dt><dd className={`font-semibold tabular-nums ${s.difference && Number(s.difference) !== 0 ? "text-danger" : "text-success"}`} dir="ltr">{s.difference ? formatMoney(s.difference, locale) : "—"}</dd></div>
              </>
            ) : null}
          </dl>
          {s.closingNotes ? <p className="mt-3 whitespace-pre-line text-sm text-muted">{s.closingNotes}</p> : null}
        </CardBody>
      </Card>
      <Card className="overflow-x-auto">
        <CardHeader title={t("movements")} />
        {s.movements.length === 0 ? <p className="px-5 py-4 text-sm text-muted">{t("noMovement")}</p> : (
          <Table>
            <thead><Tr><Th>{t("when")}</Th><Th>{t("kind")}</Th><Th>{t("label")}</Th><Th className="text-end">{t("in")}</Th><Th className="text-end">{t("out")}</Th></Tr></thead>
            <tbody>
              {s.movements.map((m) => (
                <Tr key={m.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(m.createdAt, locale)}</Td>
                  <Td>{t(`kind_${m.kind}`)}</Td>
                  <Td>{m.paymentId || m.supplierPaymentId || m.expenseId ? <Link href={m.paymentId ? `/sales/payments/${m.paymentId}` : m.supplierPaymentId ? `/purchases/payments/${m.supplierPaymentId}` : `/expenses/${m.expenseId}`} className="text-accent hover:underline">{m.label}</Link> : m.label}{m.reference ? <span className="text-muted" dir="ltr"> · {m.reference}</span> : null}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{isOut(m.kind) ? "" : formatMoney(m.amount, locale)}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{isOut(m.kind) ? formatMoney(m.amount, locale) : ""}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
