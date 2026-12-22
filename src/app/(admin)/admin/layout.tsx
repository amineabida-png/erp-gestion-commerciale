import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ShieldCheck } from "lucide-react";
import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import { LocaleSwitcher } from "@/components/shell/locale-switcher";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { LogoutButton } from "@/components/auth/logout-button";
import { Toaster } from "@/components/ui/toast";
import { ADMIN_NAV } from "./nav";

// Every /admin route is guarded here AND in each admin server action.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  const t = await getTranslations("admin");
  const ts = await getTranslations("shell");
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-6 border-b border-border bg-background px-4">
        <Link href="/admin" className="flex items-center gap-2 font-semibold text-accent"><ShieldCheck className="h-5 w-5" aria-hidden />{t("title")}</Link>
        <nav aria-label={t("title")} className="flex gap-4 text-sm">
          {ADMIN_NAV.map((n) => <Link key={n.href} href={n.href} className="text-muted hover:text-foreground">{t(n.key)}</Link>)}
        </nav>
        <div className="ms-auto flex items-center gap-2">
          <LocaleSwitcher />
          <ThemeToggle />
          <span dir="ltr" className="hidden text-sm text-muted md:inline">{admin.email}</span>
          <Link href="/account" className="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground">{ts("myAccount")}</Link>
          <LogoutButton className="rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground" />
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 md:p-6">{children}</main>
      <Toaster />
    </div>
  );
}
