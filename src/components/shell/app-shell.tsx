"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useSidebarCollapsed } from "@/lib/client-store";
import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog as D } from "radix-ui";
import { cn } from "@/lib/cn";
import type { NavSection } from "./nav-config";
import { SidebarNav } from "./sidebar";
import { TenantSwitcher, type TenantOption } from "./tenant-switcher";
import { LocaleSwitcher } from "./locale-switcher";
import { ThemeToggle } from "./theme-toggle";
import { LogoutButton } from "@/components/auth/logout-button";

export function AppShell({
  sections, tenants, activeTenantId, userName, children,
}: { sections: NavSection[]; tenants: TenantOption[]; activeTenantId: string; userName: string; children: ReactNode }) {
  const t = useTranslations("shell");
  const tc = useTranslations("common");
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen">
      <aside
        data-testid="sidebar"
        className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-e border-border bg-background lg:flex", collapsed ? "w-[72px]" : "w-64")}
      >
        <div className={cn("flex h-14 items-center border-b border-border px-4", collapsed && "justify-center px-2")}>
          <span className={cn("font-semibold text-accent", collapsed && "sr-only")}>{tc("appName")}</span>
        </div>
        <div className="flex-1 overflow-y-auto">
          <SidebarNav sections={sections} collapsed={collapsed} />
        </div>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? t("expand") : t("collapse")}
          className="m-3 flex items-center justify-center gap-2 rounded-md p-2 text-sm text-muted hover:bg-surface-2"
        >
          {collapsed ? <PanelLeftOpen className="rtl-flip h-5 w-5" aria-hidden /> : <PanelLeftClose className="rtl-flip h-5 w-5" aria-hidden />}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur">
          <D.Root open={mobileOpen} onOpenChange={setMobileOpen}>
            <D.Trigger asChild>
              <button type="button" className="rounded-md p-2 text-muted hover:bg-surface-2 lg:hidden" aria-label={t("openMenu")}>
                <Menu className="h-5 w-5" aria-hidden />
              </button>
            </D.Trigger>
            <D.Portal>
              <D.Overlay className="fixed inset-0 z-40 bg-black/40 lg:hidden" />
              <D.Content data-testid="mobile-nav" className="fixed inset-y-0 start-0 z-50 w-72 overflow-y-auto border-e border-border bg-background lg:hidden">
                <D.Title className="flex h-14 items-center border-b border-border px-4 font-semibold text-accent">{tc("appName")}</D.Title>
                <D.Description className="sr-only">{t("openMenu")}</D.Description>
                <SidebarNav sections={sections} onNavigate={() => setMobileOpen(false)} />
              </D.Content>
            </D.Portal>
          </D.Root>
          <TenantSwitcher tenants={tenants} activeTenantId={activeTenantId} />
          <div className="ms-auto flex items-center gap-2">
            <LocaleSwitcher />
            <ThemeToggle />
            <Link href="/account" className="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground" title={t("myAccount")}><span className="hidden md:inline">{userName} · </span>{t("myAccount")}</Link>
            <LogoutButton className="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground" />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
