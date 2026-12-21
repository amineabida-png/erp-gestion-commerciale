"use client";

import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDarkTheme } from "@/lib/client-store";

export function ThemeToggle() {
  const t = useTranslations("shell");
  const [dark, toggle] = useDarkTheme();
  return (
    <button type="button" onClick={toggle} aria-pressed={dark} aria-label={dark ? t("themeLight") : t("themeDark")} className="rounded-md p-2 text-muted hover:bg-surface-2 hover:text-foreground">
      {dark ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
    </button>
  );
}
