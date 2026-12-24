import { getLocale, getTranslations } from "next-intl/server";
import { KeyRound } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatDateTime } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { API_SCOPES, listApiKeysSpec } from "@/modules/api/specs";
import { RATE_PER_MINUTE } from "@/modules/api/public";
import { revokeApiKeyAction } from "@/modules/api/actions";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { CreateKey } from "./key-forms";

export default async function ApiKeysPage() {
  const ctx = await pageContext("/settings/api-keys");
  const t = await getTranslations("apiKeys");
  const locale = (await getLocale()) as Locale;
  const { keys, calls } = await loadForPage(listApiKeysSpec, {}, ctx);
  const canCreate = ctx.permissions.has("settings.api_keys.create");
  const canRevoke = ctx.permissions.has("settings.api_keys.delete");
  const dt = (d: Date | null) => (d ? formatDateTime(d, locale) : "—");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={canCreate ? <CreateKey scopes={API_SCOPES} /> : null} />
      <Card className="mb-6 overflow-x-auto">
        {keys.length === 0 ? <EmptyState icon={<KeyRound className="h-8 w-8" />} title={t("emptyTitle")} description={t("emptyText")} /> : (
          <Table>
            <thead><Tr><Th>{t("name")}</Th><Th>{t("prefix")}</Th><Th>{t("scopes")}</Th><Th>{t("createdAt")}</Th><Th>{t("lastUsed")}</Th><Th>{t("state")}</Th>{canRevoke ? <Th /> : null}</Tr></thead>
            <tbody>
              {keys.map((k) => (
                <Tr key={k.id}>
                  <Td>{k.name}</Td><Td dir="ltr" className="font-mono text-xs">erp_{k.prefix}_…</Td>
                  <Td>{k.scopes.map((s) => t(`scope_${s}`)).join(", ")}</Td>
                  <Td>{dt(k.createdAt)}</Td><Td>{dt(k.lastUsedAt)}</Td>
                  <Td>{k.revokedAt ? <Badge tone="neutral">{t("revokedOn", { date: dt(k.revokedAt) })}</Badge> : <Badge tone="success">{t("active")}</Badge>}</Td>
                  {canRevoke ? <Td className="text-end">{k.revokedAt ? null : <ConfirmAction label={t("revoke")} title={t("revoke")} message={t("revokeConfirm", { name: k.name })} confirmLabel={t("revoke")} variant="danger" action={revokeApiKeyAction} payload={{ id: k.id }} successMessage={t("revoked")} />}</Td> : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card className="mb-6">
        <CardHeader title={t("docTitle")} description={t("docHelp", { rate: RATE_PER_MINUTE })} />
        <div className="space-y-2 px-4 pb-4 text-sm">
          <pre dir="ltr" className="overflow-x-auto rounded-md border border-border bg-surface-2 p-3 text-xs">{`curl -H "Authorization: Bearer erp_xxxxxxxxxxxx_…" \\
  "https://<adresse-de-l-application>/api/v1/customers?page=1&pageSize=50"`}</pre>
          <ul className="list-disc space-y-1 ps-5">
            {API_SCOPES.map((s) => <li key={s}><code dir="ltr">/api/v1/{s}</code> — {t(`doc_${s}`)}</li>)}
          </ul>
          <p className="text-muted">{t("docErrors")}</p>
        </div>
      </Card>
      <Card className="overflow-x-auto">
        <CardHeader title={t("callsTitle")} description={t("callsHelp")} />
        {calls.length === 0 ? <p className="p-4 text-sm text-muted">{t("noCall")}</p> : (
          <Table>
            <thead><Tr><Th>{t("when")}</Th><Th>{t("key")}</Th><Th>{t("path")}</Th><Th>{t("status")}</Th><Th>{t("ip")}</Th></Tr></thead>
            <tbody>
              {calls.map((c) => (
                <Tr key={c.id}><Td>{dt(c.at)}</Td><Td>{c.keyName}</Td><Td dir="ltr" className="font-mono text-xs">{c.method} {c.path}</Td>
                  <Td><Badge tone={c.status < 300 ? "success" : c.status === 429 ? "warning" : "danger"}>{c.status}</Badge></Td><Td dir="ltr">{c.ip ?? "—"}</Td></Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
