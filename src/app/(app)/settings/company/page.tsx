import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getCompanyProfileSpec } from "@/modules/settings/company/specs";
import { PageHeader } from "@/components/ui/page-header";
import { CompanyForm, LogoForm } from "./company-form";

export default async function CompanyPage() {
  const ctx = await pageContext();
  const t = await getTranslations("company");
  const p = await loadForPage(getCompanyProfileSpec, {}, ctx);
  const canEdit = ctx.permissions.has("settings.company.update");
  const profile = {
    legalName: p.legalName, tradeName: p.tradeName ?? "", legalForm: p.legalForm ?? "", ice: p.ice, ifNumber: p.ifNumber ?? "",
    rcNumber: p.rcNumber ?? "", rcCity: p.rcCity ?? "", tpNumber: p.tpNumber ?? "", cnssNumber: p.cnssNumber ?? "",
    capitalMad: p.capitalMad?.toFixed(2) ?? "", address: p.address ?? "", city: p.city, phone: p.phone ?? "", email: p.email ?? "", website: p.website ?? "",
  };
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <CompanyForm profile={profile} canEdit={canEdit} />
        <LogoForm hasLogo={!!p.logoFileKey} canEdit={canEdit} />
      </div>
    </>
  );
}
