import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";

const TONE = { PENDING: "warning", PAID: "success", CANCELLED: "neutral" } as const;

export async function VoucherBadge({ status }: { status: keyof typeof TONE }) {
  const t = await getTranslations("vouchers");
  return <Badge tone={TONE[status]}>{t(`status_${status}`)}</Badge>;
}
