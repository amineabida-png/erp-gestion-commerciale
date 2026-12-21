import { getTranslations } from "next-intl/server";
import { Warehouse } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listWarehousesSpec } from "@/modules/settings/warehouses/specs";
import { listBranchesSpec } from "@/modules/settings/branches/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ArchiveWarehouseButton, WarehouseDialog } from "./warehouse-forms";

export default async function WarehousesPage() {
  const ctx = await pageContext();
  const t = await getTranslations("warehouses");
  const tc = await getTranslations("common");
  const rows = await loadForPage(listWarehousesSpec, {}, ctx);
  const branches = ctx.permissions.has("settings.branches.view")
    ? (await loadForPage(listBranchesSpec, {}, ctx)).filter((b) => b.active).map((b) => ({ id: b.id, label: `${b.code} — ${b.name}` }))
    : [];
  const branchLabel = (id: string | null) => (id ? branches.find((b) => b.id === id)?.label ?? tc("none") : t("noBranch"));
  const canCreate = ctx.permissions.has("settings.warehouses.create");
  const canUpdate = ctx.permissions.has("settings.warehouses.update");
  const canArchive = ctx.permissions.has("settings.warehouses.delete");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={canCreate ? <WarehouseDialog mode="create" branches={branches} /> : null} />
      <Card>
        {rows.length === 0 ? (
          <div className="p-6"><EmptyState icon={<Warehouse className="h-8 w-8" />} title={t("empty")} /></div>
        ) : (
          <Table>
            <thead><tr><Th>{t("code")}</Th><Th>{t("title")}</Th><Th>{t("branch")}</Th><Th>{tc("status")}</Th><Th className="text-end">{tc("actions")}</Th></tr></thead>
            <tbody>
              {rows.map((w) => (
                <Tr key={w.id}>
                  <Td className="font-mono text-xs" dir="ltr">{w.code}</Td>
                  <Td className="font-medium">{w.name}</Td>
                  <Td>{branchLabel(w.branchId)}</Td>
                  <Td>{w.active ? <Badge tone="success">{tc("active")}</Badge> : <Badge>{tc("archived")}</Badge>}</Td>
                  <Td className="text-end">
                    <div className="inline-flex gap-2">
                      {canUpdate && w.active ? <WarehouseDialog mode="edit" branches={branches} warehouse={{ id: w.id, name: w.name, branchId: w.branchId ?? "" }} /> : null}
                      {canArchive && w.active ? <ArchiveWarehouseButton id={w.id} name={w.name} /> : null}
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
