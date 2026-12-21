import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listRolesSpec } from "@/modules/users/roles/specs";
import { PERMISSIONS } from "@/platform/permissions/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { DeleteRoleButton, RoleDialog } from "./role-forms";

export default async function RolesPage() {
  const ctx = await pageContext();
  const t = await getTranslations("roles");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const roles = await loadForPage(listRolesSpec, {}, ctx);
  // A user can only grant what they hold: the matrix only offers those permissions.
  const grantable = PERMISSIONS.filter((p) => ctx.permissions.has(p));
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={ctx.permissions.has("users.roles.create") ? <RoleDialog mode="create" grantable={grantable} /> : null} />
      <Card>
        <Table>
          <thead><tr><Th>{t("title")}</Th><Th>{t("permissions")}</Th><Th>{t("membersCount")}</Th><Th className="text-end">{tc("actions")}</Th></tr></thead>
          <tbody>
            {roles.map((r) => {
              const name = (r.name as Record<string, string>)[locale] ?? r.key;
              const editable = r.key !== "admin" && ctx.permissions.has("users.roles.update") && r.permissions.every((p) => ctx.permissions.has(p));
              return (
                <Tr key={r.id}>
                  <Td><span className="font-medium">{name}</span> <Badge className="ms-2">{r.system ? t("system") : t("custom")}</Badge></Td>
                  <Td dir="ltr" className="text-start">{r.key === "admin" ? <span className="text-muted">{t("adminLocked")}</span> : r.permissions.length}</Td>
                  <Td>{r.members}</Td>
                  <Td className="text-end">
                    <div className="inline-flex gap-2">
                      {editable ? <RoleDialog mode="edit" grantable={grantable} role={{ id: r.id, name, permissions: r.permissions }} /> : null}
                      {!r.system && r.members === 0 && ctx.permissions.has("users.roles.delete") ? <DeleteRoleButton id={r.id} name={name} /> : null}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
