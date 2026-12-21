import { getFormatter, getTranslations } from "next-intl/server";
import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import { listActiveSupportGrants } from "@/platform/admin/support";
import { startSupportSessionAction } from "@/platform/admin/actions";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requirePlatformAdmin();
  const t = await getTranslations("admin");
  const f = await getFormatter();
  const grants = await listActiveSupportGrants();
  const { error } = await searchParams;
  return (
    <>
      <PageHeader title={t("support")} description={t("supportHelp")} />
      {error ? <p role="alert" className="mb-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">{t("supportRefused")}</p> : null}
      <Card>
        {grants.length === 0 ? (
          <div className="p-6"><EmptyState title={t("noGrant")} /></div>
        ) : (
          <Table>
            <thead><tr><Th>{t("company")}</Th><Th>{t("expiresAt")}</Th><Th /></tr></thead>
            <tbody>
              {grants.map((g) => (
                <Tr key={g.id}>
                  <Td className="font-medium">{g.tenantName}</Td>
                  <Td dir="ltr" className="text-start">{f.dateTime(g.expiresAt, { dateStyle: "short", timeStyle: "short" })}</Td>
                  <Td className="text-end">
                    <form action={startSupportSessionAction}>
                      <input type="hidden" name="tenantId" value={g.tenantId} />
                      <Button type="submit" size="sm">{t("openSession")}</Button>
                    </form>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
