import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { pageContext } from "@/platform/actions/page";
import { SectionTabs } from "@/components/ui/section-tabs";
import { INVENTORY_TABS } from "./tabs-config";

export default async function InventoryLayout({ children }: { children: ReactNode }) {
  const ctx = await pageContext();
  const t = await getTranslations("inventory.tabs");
  const tabs = INVENTORY_TABS.filter((x) => ctx.permissions.has(x.permission)).map(({ key, href }) => ({ key, href, label: t(key) }));
  return (
    <>
      {tabs.length > 1 ? <SectionTabs label={t("label")} tabs={tabs} /> : null}
      {children}
    </>
  );
}
