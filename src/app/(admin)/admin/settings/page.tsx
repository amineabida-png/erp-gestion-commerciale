import { requirePlatformAdmin } from "@/platform/admin/guard-server";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { getPlatformSettings } from "@/platform/admin/settings";
import { PlatformSettingsForm } from "./settings-form";

export default async function PlatformSettingsPage() {
  await requirePlatformAdmin();
  const t = await getTranslations("platformSettings");
  const s = await getPlatformSettings();
  // Only plain strings go to the client form (no id, no dates).
  const initial = s ? { ...s, id: undefined, updatedAt: undefined, invoiceDueDays: String(s.invoiceDueDays), graceDays: String(s.graceDays) } : null;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Card className="p-5">
        <PlatformSettingsForm initial={initial} />
      </Card>
    </>
  );
}
