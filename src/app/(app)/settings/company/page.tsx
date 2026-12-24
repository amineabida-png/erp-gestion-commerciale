import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getCompanyProfileSpec } from "@/modules/settings/company/specs";
import { PageHeader } from "@/components/ui/page-header";
import { CompanyForm, LogoForm } from "./company-form";
import { CashStampForm } from "./cash-stamp-form";
import { getCashStampSettingSpec } from "@/modules/settings/company/cash-stamp";
import { getActivitySettingSpec } from "@/modules/settings/company/activity";
import { ActivityForm } from "./activity-form";
import { PaymentLawForm } from "./payment-law-form";
import { getPaymentLawSettingSpec } from "@/modules/payment-terms/settings";

export default async function CompanyPage() {
  const ctx = await pageContext();
  const t = await getTranslations("company");
  const p = await loadForPage(getCompanyProfileSpec, {}, ctx);
  const canEdit = ctx.permissions.has("settings.company.update");
  const stamp = await loadForPage(getCashStampSettingSpec, {}, ctx);
  const activity = await loadForPage(getActivitySettingSpec, {}, ctx);
  const paymentLaw = await loadForPage(getPaymentLawSettingSpec, {}, ctx);
  const profile = {
    legalName: p.legalName, tradeName: p.tradeName ?? "", legalForm: p.legalForm ?? "", ice: p.ice, ifNumber: p.ifNumber ?? "",
    rcNumber: p.rcNumber ?? "", rcCity: p.rcCity ?? "", tpNumber: p.tpNumber ?? "", cnssNumber: p.cnssNumber ?? "",
    capitalMad: p.capitalMad?.toFixed(2) ?? "", address: p.address ?? "", city: p.city, phone: p.phone ?? "", email: p.email ?? "", website: p.website ?? "",
    bankName: p.bankName ?? "", rib: p.rib ?? "", ticketFooter: p.ticketFooter ?? "",
  };
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <CompanyForm profile={profile} canEdit={canEdit} />
        <div className="space-y-6">
          <ActivityForm setting={activity} canEdit={canEdit} canToggleStock={ctx.permissions.has("settings.modules.update")} />
          <PaymentLawForm setting={paymentLaw} canEdit={canEdit} />
          <LogoForm hasLogo={!!p.logoFileKey} canEdit={canEdit} />
          <CashStampForm exemption={stamp.exemption} canEdit={canEdit} />
        </div>
      </div>
    </>
  );
}
