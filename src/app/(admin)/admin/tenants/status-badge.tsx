import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import type { EffectiveStatus, StatusReason } from "@/platform/tenancy/status";

const TONE = { TRIAL: "info", ACTIVE: "success", READ_ONLY: "warning", SUSPENDED: "danger" } as const;

export async function TenantStatusBadge({ status, reason }: { status: EffectiveStatus; reason: StatusReason }) {
  const t = await getTranslations("tenants");
  return (
    <Badge tone={TONE[status]}>
      {t(`status_${status}`)}{reason && reason !== "suspended" ? ` · ${t(`reason_${reason}`)}` : ""}
    </Badge>
  );
}
