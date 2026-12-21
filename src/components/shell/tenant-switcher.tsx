"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { switchTenantAction } from "@/platform/auth/actions";
import { DropdownItem, DropdownLabel, DropdownMenu } from "@/components/ui/dropdown-menu";

export type TenantOption = { tenantId: string; tenantName: string };

export function TenantSwitcher({ tenants, activeTenantId }: { tenants: TenantOption[]; activeTenantId: string }) {
  const t = useTranslations("shell");
  const active = tenants.find((x) => x.tenantId === activeTenantId);
  if (tenants.length <= 1) {
    return <span className="truncate text-sm font-semibold" data-testid="company-name">{active?.tenantName}</span>;
  }
  return (
    <DropdownMenu
      align="start"
      trigger={
        <button type="button" className="inline-flex max-w-64 items-center gap-2 rounded-md px-2 py-1 text-sm font-semibold hover:bg-surface-2" aria-label={t("switchCompany")}>
          <span className="truncate" data-testid="company-name">{active?.tenantName}</span>
          <ChevronsUpDown className="h-4 w-4 text-muted" aria-hidden />
        </button>
      }
    >
      <DropdownLabel>{t("switchCompany")}</DropdownLabel>
      {tenants.map((tn) => (
        <DropdownItem
          key={tn.tenantId}
          onSelect={() => {
            const fd = new FormData();
            fd.set("tenantId", tn.tenantId);
            void switchTenantAction(fd);
          }}
        >
          <Check className={tn.tenantId === activeTenantId ? "h-4 w-4" : "h-4 w-4 opacity-0"} aria-hidden />
          {tn.tenantName}
        </DropdownItem>
      ))}
    </DropdownMenu>
  );
}
