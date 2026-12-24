import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { pageContext } from "@/platform/actions/page";
import { SectionTabs } from "@/components/ui/section-tabs";
import { REPORT_TABS } from "./tabs-config";

export default async function ReportsLayout({ children }: { children: ReactNode }) {
  const ctx = await pageContext();
  const t = await getTranslations("reports.tabs");
  const tabs = REPORT_TABS.filter((x) => x.permissions.every((p) => ctx.permissions.has(p))).map(({ key, href }) => ({ key, href, label: t(key) }));
  return (
    <>
      {tabs.length > 1 ? <SectionTabs label={t("label")} tabs={tabs} /> : null}
      {children}
    </>
  );
}
