import { getFormatter, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listFiscalYearsSpec } from "@/modules/settings/fiscal-years/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { CloseFiscalYearButton, ReopenFiscalYearButton, FiscalYearDialog } from "./fiscal-year-forms";

export default async function FiscalYearsPage() {
  const ctx = await pageContext();
  const t = await getTranslations("fiscalYears");
  const tc = await getTranslations("common");
  const f = await getFormatter();
  const rows = await loadForPage(listFiscalYearsSpec, {}, ctx);
  const d = (x: Date) => f.dateTime(x, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={ctx.permissions.has("settings.fiscal_years.create") ? <FiscalYearDialog /> : null} />
      <Card>
        <Table>
          <thead><tr><Th>{t("code")}</Th><Th>{t("start")}</Th><Th>{t("end")}</Th><Th>{tc("status")}</Th><Th className="text-end">{tc("actions")}</Th></tr></thead>
          <tbody>
            {rows.map((y) => (
              <Tr key={y.id}>
                <Td className="font-medium">{y.code}</Td>
                <Td dir="ltr" className="text-start">{d(y.startDate)}</Td>
                <Td dir="ltr" className="text-start">{d(y.endDate)}</Td>
                <Td>{y.status === "OPEN" ? <Badge tone="success">{t("open")}</Badge> : <Badge>{t("closed")}</Badge>}</Td>
                <Td className="text-end">{y.status === "OPEN" && ctx.permissions.has("settings.fiscal_years.validate") ? <CloseFiscalYearButton id={y.id} code={y.code} /> : null}{y.status === "CLOSED" && ctx.permissions.has("settings.fiscal_years.cancel") ? <ReopenFiscalYearButton id={y.id} code={y.code} /> : null}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
