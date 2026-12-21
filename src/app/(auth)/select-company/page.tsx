import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionOrNull } from "@/platform/auth/request-context";
import { listUserTenants } from "@/platform/auth/context";
import { switchTenantAction } from "@/platform/auth/actions";
import { AuthCard } from "@/components/auth/auth-card";
import { LogoutButton } from "@/components/auth/logout-button";

export default async function SelectCompanyPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const t = await getTranslations("auth");
  const tenants = await listUserTenants(session.user.id);

  return (
    <AuthCard title={t("selectTitle")} subtitle={tenants.length ? t("selectSubtitle") : undefined}>
      {tenants.length === 0 ? <p className="text-sm text-gray-700">{t("noCompany")}</p> : null}
      <ul className="space-y-2">
        {tenants.map((tn) => (
          <li key={tn.tenantId}>
            <form action={switchTenantAction}>
              <input type="hidden" name="tenantId" value={tn.tenantId} />
              <button type="submit" className="w-full rounded-md border border-gray-300 px-4 py-3 text-start hover:bg-gray-50">
                <span className="block font-medium">{tn.tenantName}</span>
              </button>
            </form>
          </li>
        ))}
      </ul>
      <div className="mt-6"><LogoutButton /></div>
    </AuthCard>
  );
}
