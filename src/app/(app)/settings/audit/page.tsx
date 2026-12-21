import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { Download } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { AUDIT_PAGE_SIZE, listAuditSpec } from "@/modules/audit/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await pageContext();
  const t = await getTranslations("audit");
  const tc = await getTranslations("common");
  const f = await getFormatter();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const { rows, total } = await loadForPage(listAuditSpec, { page }, ctx);
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const canExport = ctx.permissions.has("audit.logs.export");
  return (
    <>
      <PageHeader
        title={t("title")} description={t("description")}
        actions={canExport ? (
          <a href="/api/audit/export" className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium hover:bg-surface-2">
            <Download className="h-4 w-4" aria-hidden />{t("export")}
          </a>
        ) : null}
      />
      <Card>
        {rows.length === 0 ? (
          <div className="p-6"><EmptyState title={t("empty")} /></div>
        ) : (
          <Table>
            <thead><tr><Th>{t("date")}</Th><Th>{t("action")}</Th><Th>{t("entity")}</Th><Th>{t("user")}</Th><Th>{t("ip")}</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td dir="ltr" className="whitespace-nowrap text-start">{f.dateTime(r.at, { dateStyle: "short", timeStyle: "medium" })}</Td>
                  <Td><code dir="ltr" className="text-xs">{r.action}</code> {r.support ? <Badge tone="warning">{t("support")}</Badge> : null}</Td>
                  <Td><code dir="ltr" className="text-xs">{r.entity}</code></Td>
                  <Td>{r.userName ?? tc("none")}{r.userEmail ? <span dir="ltr" className="block text-xs text-muted">{r.userEmail}</span> : null}</Td>
                  <Td dir="ltr" className="text-start text-xs">{r.ip ?? tc("none")}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        {pages > 1 ? (
          <nav className="flex items-center justify-between border-t border-border px-5 py-3 text-sm" aria-label={t("title")}>
            {page > 1 ? <Link href={`/settings/audit?page=${page - 1}`} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={`/settings/audit?page=${page + 1}`} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </nav>
        ) : null}
      </Card>
    </>
  );
}
