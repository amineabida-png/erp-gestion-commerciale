import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Lock } from "lucide-react";
import type { StatusReason } from "@/platform/tenancy/status";

/** Explains why the company is read-only or suspended; data stays readable and exportable. */
export async function StatusBanner({ status, reason, canSeeSubscription }: { status: string; reason: StatusReason; canSeeSubscription: boolean }) {
  if (status !== "READ_ONLY" && status !== "SUSPENDED") return null;
  const t = await getTranslations("tenantStatus");
  const key = reason ?? "manual";
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 bg-danger-subtle px-4 py-2 text-sm text-danger" data-testid="status-banner">
      <Lock className="h-4 w-4" aria-hidden />
      <span className="font-semibold">{t(`title_${status === "SUSPENDED" ? "suspended" : "read_only"}`)}</span>
      <span>{t(`reason_${key}`)}</span>
      {canSeeSubscription && status === "READ_ONLY" ? <Link href="/settings/subscription" className="ms-auto font-medium underline">{t("toSubscription")}</Link> : null}
    </div>
  );
}
