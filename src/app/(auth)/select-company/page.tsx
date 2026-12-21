import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionOrNull } from "@/platform/auth/request-context";
import { listUserTenants } from "@/platform/auth/context";
import { switchTenantAction } from "@/platform/auth/actions";
import { AuthCard } from "@/components/auth/auth-card";
import { LogoutButton } from "@/components/auth/logout-button";
import Link from "next/link";
import { isPlatformAdmin } from "@/platform/admin/guard";

export default async function SelectCompanyPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const t = await getTranslations("auth");
  const [tenants, platformAdmin] = await Promise.all([listUserTenants(session.user.id), isPlatformAdmin(session.user.id)]);

  return (
    <AuthCard title={t("selectTitle")} subtitle={tenants.length ? t("selectSubtitle") : undefined}>
      {tenants.length === 0 ? <p className="text-sm text-muted">{t("noCompany")}</p> : null}
      <ul className="space-y-2">
        {tenants.map((tn) => (
          <li key={tn.tenantId}>
            <form action={switchTenantAction}>
              <input type="hidden" name="tenantId" value={tn.tenantId} />
              <button type="submit" className="w-full rounded-md border border-input px-4 py-3 text-start hover:bg-surface-2">
                <span className="block font-medium">{tn.tenantName}</span>
              </button>
            </form>
          </li>
        ))}
      </ul>
      {platformAdmin ? (
        <p className="mt-4 text-sm"><Link href="/admin" className="font-medium text-accent hover:underline">{t("adminSpace")}</Link></p>
      ) : null}
      <div className="mt-6"><LogoutButton /></div>
    </AuthCard>
  );
}
