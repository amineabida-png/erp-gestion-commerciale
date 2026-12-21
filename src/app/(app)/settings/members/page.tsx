import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listMembersSpec } from "@/modules/users/members/specs";
import { listRolesSpec } from "@/modules/users/roles/specs";
import { listBranchesSpec } from "@/modules/settings/branches/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { DisableMemberButton, MemberDialog, ReinviteButton } from "./member-forms";

type LocalName = Record<string, string>;

export default async function MembersPage() {
  const ctx = await pageContext();
  const t = await getTranslations("members");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const members = await loadForPage(listMembersSpec, {}, ctx);
  const roles = ctx.permissions.has("users.roles.view")
    ? (await loadForPage(listRolesSpec, {}, ctx)).map((r) => ({ id: r.id, label: (r.name as LocalName)[locale] ?? r.key, permissions: r.permissions }))
    : [];
  // Only roles the current user may grant are offered (the server enforces it too).
  const grantable = roles.filter((r) => r.permissions.every((p) => ctx.permissions.has(p)));
  const branches = ctx.permissions.has("settings.branches.view")
    ? (await loadForPage(listBranchesSpec, {}, ctx)).filter((b) => b.active).map((b) => ({ id: b.id, label: `${b.code} — ${b.name}` }))
    : [];
  const canInvite = ctx.permissions.has("users.members.create") && grantable.length > 0;
  const canUpdate = ctx.permissions.has("users.members.update") && grantable.length > 0;
  const canDisable = ctx.permissions.has("users.members.delete");
  // Same rule as the server: only members whose role is included in mine, and never myself unless admin.
  const manageable = (m: (typeof members)[number]) => {
    const perms = roles.find((r) => r.id === m.roleId)?.permissions;
    return !!perms && perms.every((p) => ctx.permissions.has(p)) && (m.userId !== ctx.userId || ctx.roleKey === "admin");
  };
  const tone = { ACTIVE: "success", INVITED: "warning", DISABLED: "neutral" } as const;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} actions={canInvite ? <MemberDialog mode="invite" roles={grantable} branches={branches} /> : null} />
      <Card>
        <Table>
          <thead><tr><Th>{t("name")}</Th><Th>{t("email")}</Th><Th>{t("role")}</Th><Th>{t("scope")}</Th><Th>{tc("status")}</Th><Th className="text-end">{tc("actions")}</Th></tr></thead>
          <tbody>
            {members.map((m) => (
              <Tr key={m.membershipId}>
                <Td className="font-medium">{m.status === "INVITED" ? tc("none") : m.name} {m.userId === ctx.userId ? <span className="text-muted">{t("you")}</span> : null}</Td>
                <Td dir="ltr" className="text-start">{m.email}</Td>
                <Td>{(m.roleName as LocalName)[locale] ?? m.roleKey}</Td>
                <Td>{m.branchScope === "ALL" ? t("scopeAll") : m.branchIds.map((id) => branches.find((b) => b.id === id)?.label ?? "").filter(Boolean).join(", ")}</Td>
                <Td><Badge tone={tone[m.status as keyof typeof tone]}>{t(`statuses.${m.status}`)}</Badge></Td>
                <Td className="text-end">
                  {manageable(m) ? (
                    <div className="inline-flex gap-2">
                      {m.status !== "ACTIVE" && canInvite && grantable.some((r) => r.id === m.roleId) ? (
                        <ReinviteButton email={m.email} roleId={m.roleId} branchScope={m.branchScope} branchIds={m.branchIds} disabled={m.status === "DISABLED"} />
                      ) : null}
                      {m.status !== "DISABLED" && canUpdate ? <MemberDialog mode="edit" roles={grantable} branches={branches} member={{ membershipId: m.membershipId, name: m.name ?? m.email, roleId: m.roleId, branchScope: m.branchScope, branchIds: m.branchIds }} /> : null}
                      {m.status !== "DISABLED" && canDisable && m.userId !== ctx.userId ? <DisableMemberButton membershipId={m.membershipId} name={m.name ?? m.email} /> : null}
                    </div>
                  ) : null}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
