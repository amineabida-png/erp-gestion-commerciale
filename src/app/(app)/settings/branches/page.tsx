import { getTranslations } from "next-intl/server";
import { MapPin } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listBranchesSpec } from "@/modules/settings/branches/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ArchiveBranchButton, BranchDialog } from "./branch-forms";

export default async function BranchesPage() {
  const ctx = await pageContext();
  const t = await getTranslations("branches");
  const tc = await getTranslations("common");
  const rows = await loadForPage(listBranchesSpec, {}, ctx);
  const canCreate = ctx.permissions.has("settings.branches.create");
  const canUpdate = ctx.permissions.has("settings.branches.update");
  const canArchive = ctx.permissions.has("settings.branches.delete");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={canCreate ? <BranchDialog mode="create" /> : null} />
      <Card>
        {rows.length === 0 ? (
          <div className="p-6"><EmptyState icon={<MapPin className="h-8 w-8" />} title={t("empty")} action={canCreate ? <BranchDialog mode="create" /> : null} /></div>
        ) : (
          <Table>
            <thead>
              <tr><Th>{t("code")}</Th><Th>{t("name")}</Th><Th>{t("city")}</Th><Th>{tc("status")}</Th><Th className="text-end">{tc("actions")}</Th></tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <Tr key={b.id}>
                  <Td className="font-mono text-xs" dir="ltr">{b.code}</Td>
                  <Td className="font-medium">{b.name}</Td>
                  <Td>{b.city ?? tc("none")}</Td>
                  <Td>{b.active ? <Badge tone="success">{tc("active")}</Badge> : <Badge>{tc("archived")}</Badge>}</Td>
                  <Td className="text-end">
                    <div className="inline-flex gap-2">
                      {canUpdate && b.active ? <BranchDialog mode="edit" branch={{ id: b.id, code: b.code, name: b.name, city: b.city ?? "", address: b.address ?? "" }} /> : null}
                      {canArchive && b.active ? <ArchiveBranchButton id={b.id} name={b.name} /> : null}
                    </div>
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
