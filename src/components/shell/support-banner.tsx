import { getTranslations } from "next-intl/server";
import { LifeBuoy } from "lucide-react";
import { endSupportSessionAction } from "@/platform/admin/actions";

/** Always visible during a support session: read-only mode, traced, and a way out. */
export async function SupportBanner({ tenantName }: { tenantName: string }) {
  const t = await getTranslations("support");
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 bg-warning-subtle px-4 py-2 text-sm text-warning" data-testid="support-banner">
      <LifeBuoy className="h-4 w-4" aria-hidden />
      <span className="font-semibold">{t("bannerTitle", { company: tenantName })}</span>
      <span>{t("bannerText")}</span>
      <form action={endSupportSessionAction} className="ms-auto">
        <button type="submit" className="rounded-md border border-warning/50 px-3 py-1 font-medium hover:bg-background">{t("endSession")}</button>
      </form>
    </div>
  );
}
