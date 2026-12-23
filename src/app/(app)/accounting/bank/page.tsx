import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Landmark } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDate } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listBankStatementsSpec } from "@/modules/accounting/bank";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { ImportStatementForm } from "./bank-forms";

export default async function BankPage() {
  const ctx = await pageContext("/accounting/bank");
  const t = await getTranslations("accounting");
  const locale = (await getLocale()) as Locale;
  const rows = await loadForPage(listBankStatementsSpec, {}, ctx);
  return (
    <>
      <PageHeader title={t("bankTitle")} description={t("bankDescription")} />
      {ctx.permissions.has("accounting.bank.create") ? <ImportStatementForm /> : null}
      {rows.length === 0 ? <EmptyState icon={<Landmark className="h-8 w-8" />} title={t("bankEmpty")} description={t("bankEmptyText")} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <thead><Tr><Th>{t("statementFile")}</Th><Th>{t("from")}</Th><Th>{t("to")}</Th><Th className="text-end">{t("statementLines")}</Th><Th>{t("status")}</Th></Tr></thead>
            <tbody>
              {rows.map((s) => (
                <Tr key={s.id}>
                  <Td><Link href={`/accounting/bank/${s.id}`} className="text-accent hover:underline">{s.fileName}</Link></Td>
                  <Td dir="ltr">{formatDate(s.startDate, locale, "UTC")}</Td>
                  <Td dir="ltr">{formatDate(s.endDate, locale, "UTC")}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{s.matched} / {s.lines}</Td>
                  <Td>{s.matched === s.lines ? <Badge tone="success">{t("reconciled")}</Badge> : <Badge tone="warning">{t("toReconcile", { count: s.lines - s.matched })}</Badge>}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
