import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { casablancaToday } from "@/platform/fiscal/rates";
import { expenseOptionsSpec } from "@/modules/expenses/specs";
import { PageHeader } from "@/components/ui/page-header";
import { ExpenseForm } from "./expense-form";

export default async function NewExpensePage() {
  const ctx = await pageContext("/expenses/new");
  const t = await getTranslations("expenses");
  const tp = await getTranslations("payments");
  const options = await loadForPage(expenseOptionsSpec, {}, ctx);
  return (
    <>
      <PageHeader title={t("new")} description={t("newDescription")} />
      <p className="mb-4 text-sm"><Link href="/expenses" className="text-accent hover:underline">{tp("backToList")}</Link></p>
      <ExpenseForm options={options} today={casablancaToday().toISOString().slice(0, 10)} />
    </>
  );
}
