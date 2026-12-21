import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { TriangleAlert } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listTaxesSpec } from "@/platform/fiscal/rates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export default async function TaxesPage() {
  const ctx = await pageContext();
  const t = await getTranslations("taxes");
  const tf = await getTranslations("fiscal");
  const locale = await getLocale();
  const f = await getFormatter();
  const data = await loadForPage(listTaxesSpec, {}, ctx);
  const status = (s: string) => (s === "VALIDATED" ? <Badge tone="success">{t("validated")}</Badge> : <Badge tone="warning">{t("unverified")}</Badge>);
  const pct = (v: string) => `${f.number(Number(v), { maximumFractionDigits: 2 })} %`;
  return (
    <>
      <PageHeader title={t("title")} description={t("description", { date: f.dateTime(data.date, { dateStyle: "long", timeZone: "UTC" }) })} />
      {data.anyUnverified ? (
        <div role="status" className="mb-6 flex gap-3 rounded-lg border border-warning/40 bg-warning-subtle p-4 text-sm text-warning">
          <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden />
          <div><p className="font-semibold">{t("bannerTitle")}</p><p className="mt-1">{t("bannerText")}</p></div>
        </div>
      ) : null}
      <div className="space-y-6">
        <Card>
          <CardHeader title={t("vatTitle")} />
          <Table>
            <thead><tr><Th>{t("label")}</Th><Th>{t("rate")}</Th><Th>{t("source")}</Th><Th>{t("status")}</Th></tr></thead>
            <tbody>
              {data.vat.map((r) => (
                <Tr key={r.id}><Td className="font-medium">{r.label[locale] ?? r.code}</Td><Td dir="ltr" className="text-start tabular-nums">{pct(r.ratePercent)}</Td><Td className="text-xs text-muted">{r.sourceRef}</Td><Td>{status(r.status)}</Td></Tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title={t("stampTitle")} />
          <Table>
            <thead><tr><Th>{t("appliesTo")}</Th><Th>{t("rate")}</Th><Th>{t("source")}</Th><Th>{t("status")}</Th></tr></thead>
            <tbody>
              {data.stamp.map((r) => (
                <Tr key={r.id}><Td className="font-medium">{t("cashPayment")}</Td><Td dir="ltr" className="text-start tabular-nums">{pct(r.ratePercent)}</Td><Td className="text-xs text-muted">{r.sourceRef}</Td><Td>{status(r.status)}</Td></Tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title={t("mentionsTitle")} description={t("mentionsDescription")} />
          <Table>
            <thead><tr><Th>{t("mention")}</Th><Th>{t("appliesTo")}</Th><Th>{t("status")}</Th></tr></thead>
            <tbody>
              {data.mentions.map((m) => (
                <Tr key={m.key}><Td>{tf(`mentions.${m.key}`)}</Td><Td>{tf(`appliesTo.${m.appliesTo}`)}</Td><Td>{status(m.status)}</Td></Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
