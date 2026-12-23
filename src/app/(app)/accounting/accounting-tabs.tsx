"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";

export type AccountingTab = { key: string; href: string };

/** Sous-menu de la comptabilité : l'onglet le plus précis qui correspond à l'adresse est actif. */
export function AccountingTabs({ tabs }: { tabs: AccountingTab[] }) {
  const t = useTranslations("accounting.tabs");
  const pathname = usePathname();
  const active = tabs.map((x) => x.href).filter((h) => pathname === h || pathname.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label={t("label")} className="mb-5 overflow-x-auto border-b border-border print:hidden">
      <ul className="flex min-w-max gap-1">
        {tabs.map((x) => (
          <li key={x.key}>
            <Link
              href={x.href}
              aria-current={x.href === active ? "page" : undefined}
              className={cn("-mb-px inline-block border-b-2 px-3 py-2 text-sm", x.href === active ? "border-accent text-foreground" : "border-transparent text-muted hover:text-foreground")}
            >
              {t(x.key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
