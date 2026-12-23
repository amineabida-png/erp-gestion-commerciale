import type { ReactNode } from "react";
import { pageContext } from "@/platform/actions/page";
import { AccountingTabs } from "./accounting-tabs";
import { ACCOUNTING_TABS } from "./tabs-config";

export default async function AccountingLayout({ children }: { children: ReactNode }) {
  const ctx = await pageContext();
  const tabs = ACCOUNTING_TABS.filter((x) => ctx.permissions.has(x.permission)).map(({ key, href }) => ({ key, href }));
  return (
    <>
      {tabs.length > 1 ? <AccountingTabs tabs={tabs} /> : null}
      {children}
    </>
  );
}
