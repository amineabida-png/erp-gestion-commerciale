import { getFormatter, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listSupportGrantsSpec, SUPPORT_DEFAULT_HOURS, SUPPORT_MAX_HOURS } from "@/platform/support/grants";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { GrantSupportForm, RevokeGrantButton } from "./support-forms";

export default async function SupportPage() {
  const ctx = await pageContext();
  const t = await getTranslations("support");
  const tc = await getTranslations("common");
  const f = await getFormatter();
  const grants = await loadForPage(listSupportGrantsSpec, {}, ctx);
  const dt = (d: Date) => f.dateTime(d, { dateStyle: "short", timeStyle: "short" });
  const tone = { ACTIVE: "success", EXPIRED: "neutral", REVOKED: "danger" } as const;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title={t("historyTitle")} />
          {grants.length === 0 ? (
            <div className="p-6"><EmptyState title={t("empty")} /></div>
          ) : (
            <Table>
              <thead><tr><Th>{t("grantedAt")}</Th><Th>{t("grantedBy")}</Th><Th>{t("expiresAt")}</Th><Th>{tc("status")}</Th><Th className="text-end">{tc("actions")}</Th></tr></thead>
              <tbody>
                {grants.map((g) => (
                  <Tr key={g.id}>
                    <Td dir="ltr" className="text-start">{dt(g.createdAt)}</Td>
                    <Td>{g.grantedBy ?? tc("none")}</Td>
                    <Td dir="ltr" className="text-start">{dt(g.revokedAt ?? g.expiresAt)}</Td>
                    <Td><Badge tone={tone[g.status]}>{t(`statuses.${g.status}`)}</Badge></Td>
                    <Td className="text-end">{g.status === "ACTIVE" && ctx.permissions.has("support.grants.delete") ? <RevokeGrantButton id={g.id} /> : null}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        {ctx.permissions.has("support.grants.create") ? (
          <Card className="h-fit">
            <CardHeader title={t("grantTitle")} description={t("grantDescription")} />
            <CardBody><GrantSupportForm defaultHours={SUPPORT_DEFAULT_HOURS} maxHours={SUPPORT_MAX_HOURS} /></CardBody>
          </Card>
        ) : null}
      </div>
    </>
  );
}
