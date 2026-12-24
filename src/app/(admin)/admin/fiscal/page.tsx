import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import { listFiscalRules } from "@/platform/admin/fiscal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ValidateRuleDialog } from "./validate-rule";

type Rule = { id: string; status: string; sourceRef: string | null; sourceUrl: string | null; verifiedBy: string | null; verifiedAt: Date | null; notes: string | null };

export default async function AdminFiscalPage() {
  await requirePlatformAdmin();
  const t = await getTranslations("admin");
  const tt = await getTranslations("taxes");
  const tf = await getTranslations("fiscal");
  const locale = await getLocale();
  const f = await getFormatter();
  const { vat: taxRules, stamp, mentions } = await listFiscalRules();
  const vat = taxRules.filter((r) => r.kind === "VAT");
  // Loi 69-21, art. 78-3 : taux directeur de Bank Al-Maghrib, base de l'amende de retard de paiement.
  const bam = taxRules.filter((r) => r.kind === "BAM_POLICY_RATE");
  const d = (x: Date | null) => (x ? f.dateTime(x, { dateStyle: "short", timeZone: "UTC" }) : "—");
  const statusCell = (r: Rule) => (
    <div className="space-y-1">
      {r.status === "VALIDATED" ? <Badge tone="success">{tt("validated")}</Badge> : r.status === "RETIRED" ? <Badge>{t("retired")}</Badge> : <Badge tone="warning">{tt("unverified")}</Badge>}
      {r.verifiedBy ? <p className="text-xs text-muted">{r.verifiedBy} · {d(r.verifiedAt)}</p> : null}
    </div>
  );
  const sourceCell = (r: Rule) => (
    <div className="max-w-sm space-y-1 text-xs">
      <p>{r.sourceRef}</p>
      {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" dir="ltr" className="block truncate text-accent hover:underline">{r.sourceUrl}</a> : null}
      {r.notes ? <p className="text-muted">{r.notes}</p> : null}
    </div>
  );
  const action = (kind: "tax" | "stamp" | "mention", r: Rule) => (r.status === "UNVERIFIED" ? <ValidateRuleDialog kind={kind} id={r.id} /> : null);
  return (
    <>
      <PageHeader title={t("fiscal")} description={t("fiscalHelp")} />
      <div className="space-y-6">
        <Card>
          <CardHeader title={tt("vatTitle")} />
          <Table>
            <thead><tr><Th>{tt("label")}</Th><Th>{tt("rate")}</Th><Th>{t("period")}</Th><Th>{tt("source")}</Th><Th>{tt("status")}</Th><Th /></tr></thead>
            <tbody>{vat.map((r) => (
              <Tr key={r.id}>
                <Td className="font-medium">{(r.label as Record<string, string>)[locale] ?? r.code}</Td>
                <Td dir="ltr" className="text-start tabular-nums">{r.ratePercent.toFixed(2)} %</Td>
                <Td dir="ltr" className="text-start text-xs">{d(r.effectiveFrom)} → {d(r.effectiveTo)}</Td>
                <Td>{sourceCell(r)}</Td><Td>{statusCell(r)}</Td><Td className="text-end">{action("tax", r)}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title={tt("bamTitle")} description={tt("bamHelp")} />
          <Table>
            <thead><tr><Th>{tt("rate")}</Th><Th>{t("period")}</Th><Th>{tt("source")}</Th><Th>{tt("status")}</Th><Th /></tr></thead>
            <tbody>{bam.map((r) => (
              <Tr key={r.id}>
                <Td dir="ltr" className="text-start tabular-nums">{r.ratePercent.toFixed(2)} %</Td>
                <Td dir="ltr" className="text-start text-xs">{d(r.effectiveFrom)} → {d(r.effectiveTo)}</Td>
                <Td>{sourceCell(r)}</Td><Td>{statusCell(r)}</Td><Td className="text-end">{action("tax", r)}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title={tt("stampTitle")} />
          <Table>
            <thead><tr><Th>{tt("appliesTo")}</Th><Th>{tt("rate")}</Th><Th>{t("period")}</Th><Th>{tt("source")}</Th><Th>{tt("status")}</Th><Th /></tr></thead>
            <tbody>{stamp.map((r) => (
              <Tr key={r.id}>
                <Td>{tt("cashPayment")}</Td>
                <Td dir="ltr" className="text-start tabular-nums">{r.ratePercent.toFixed(2)} %</Td>
                <Td dir="ltr" className="text-start text-xs">{d(r.effectiveFrom)} → {d(r.effectiveTo)}</Td>
                <Td>{sourceCell(r)}</Td><Td>{statusCell(r)}</Td><Td className="text-end">{action("stamp", r)}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title={tt("mentionsTitle")} />
          <Table>
            <thead><tr><Th>{tt("mention")}</Th><Th>{tt("appliesTo")}</Th><Th>{tt("source")}</Th><Th>{tt("status")}</Th><Th /></tr></thead>
            <tbody>{mentions.map((r) => (
              <Tr key={r.id}>
                <Td>{tf(`mentions.${r.key}`)}</Td><Td>{tf(`appliesTo.${r.appliesTo}`)}</Td>
                <Td>{sourceCell(r)}</Td><Td>{statusCell(r)}</Td><Td className="text-end">{action("mention", r)}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
