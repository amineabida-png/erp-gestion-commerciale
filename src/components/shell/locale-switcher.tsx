"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { setLocaleAction } from "@/platform/i18n/actions";
import { locales } from "@/platform/i18n/config";

const LABELS: Record<(typeof locales)[number], string> = { fr: "Français", ar: "العربية", en: "English" };

export function LocaleSwitcher({ className }: { className?: string }) {
  const t = useTranslations("common");
  const current = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className={className ?? "inline-flex items-center gap-2 text-sm"}>
      <span className="sr-only">{t("language")}</span>
      <select
        aria-label={t("language")}
        value={current}
        disabled={pending}
        onChange={(e) => start(async () => { await setLocaleAction(e.target.value); router.refresh(); })}
        className="rounded-md border border-gray-300 bg-transparent px-2 py-1 text-sm"
      >
        {locales.map((l) => (
          <option key={l} value={l} lang={l}>{LABELS[l]}</option>
        ))}
      </select>
    </label>
  );
}
