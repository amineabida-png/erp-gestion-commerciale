import { pageContext } from "@/platform/actions/page";
import { AgingPage } from "@/components/reports/aging-page";

export default async function PayablesPage() {
  const ctx = await pageContext("/reports/payables");
  return <AgingPage ctx={ctx} side="payables" />;
}
