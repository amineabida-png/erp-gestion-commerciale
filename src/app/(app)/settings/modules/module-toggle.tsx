"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "@/components/ui/toast";
import { setTenantModuleAction } from "@/modules/settings/modules/actions";
import { cn } from "@/lib/cn";

export function ModuleToggle({ moduleKey, enabled, disabled, label }: { moduleKey: string; enabled: boolean; disabled?: boolean; label: string }) {
  const tr = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button" role="switch" aria-checked={enabled} aria-label={label} disabled={disabled || pending}
      onClick={async () => {
        setPending(true);
        let res;
        try {
          res = await setTenantModuleAction({ key: moduleKey, enabled: !enabled });
        } catch {
          return toast.error(tr("errors.generic"));
        } finally {
          setPending(false);
        }
        if (!res.ok) return toast.error(tr.has(res.error.messageKey) ? tr(res.error.messageKey) : tr("errors.generic"));
        toast.success(tr("common.saved"));
        router.refresh();
      }}
      className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50", enabled ? "bg-accent" : "bg-surface-2 ring-1 ring-input")}
    >
      <span className={cn("inline-block h-5 w-5 rounded-full bg-background shadow transition-transform", enabled ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0.5 rtl:-translate-x-0.5")} />
    </button>
  );
}
