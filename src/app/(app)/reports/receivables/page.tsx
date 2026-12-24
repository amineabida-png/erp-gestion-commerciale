import { pageContext } from "@/platform/actions/page";
import { AgingPage } from "@/components/reports/aging-page";

export default async function ReceivablesPage() {
  const ctx = await pageContext("/reports/receivables");
  return <AgingPage ctx={ctx} side="receivables" />;
}
