import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { formatMoney, formatNumber } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { listCustomerCategoriesSpec, listPriceOptionsSpec, listPriceRulesSpec } from "@/modules/pricing/specs";
import { deleteCustomerCategoryAction, deletePriceRuleAction } from "@/modules/pricing/actions";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { CategoryForm, RuleForm } from "./price-forms";

export default async function PricesPage() {
  const ctx = await pageContext("/customers/prices");
  const t = await getTranslations("prices");
  const locale = (await getLocale()) as Locale;
  const [categories, rules] = await Promise.all([loadForPage(listCustomerCategoriesSpec, {}, ctx), loadForPage(listPriceRulesSpec, {}, ctx)]);
  const edit = ctx.permissions.has("catalog.prices.update");
  const options = edit ? await loadForPage(listPriceOptionsSpec, {}, ctx) : null;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Card className="mb-6 overflow-x-auto">
        <CardHeader title={t("categoriesTitle")} description={t("categoriesHelp")} actions={edit ? <CategoryForm /> : undefined} />
        {categories.length === 0 ? <p className="p-4 text-sm text-muted">{t("noCategory")}</p> : (
          <Table>
            <thead><Tr><Th>{t("categoryName")}</Th><Th className="text-end">{t("customersCount")}</Th>{edit ? <Th /> : null}</Tr></thead>
            <tbody>
              {categories.map((c) => (
                <Tr key={c.id}>
                  <Td>{c.name}</Td><Td className="text-end tabular-nums">{c.customers}</Td>
                  {edit ? <Td className="text-end"><span className="inline-flex gap-1"><CategoryForm category={c} />
                    <ConfirmAction label={t("delete")} title={t("deleteCategory")} message={t("deleteCategoryConfirm", { name: c.name })} confirmLabel={t("delete")} variant="danger" action={deleteCustomerCategoryAction} payload={{ id: c.id }} successMessage={t("categoryDeleted")} /></span></Td> : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card className="overflow-x-auto">
        <CardHeader title={t("rulesTitle")} description={t("rulesHelp")} actions={edit && options ? <RuleForm options={options} categories={categories} /> : undefined} />
        {rules.length === 0 ? <p className="p-4 text-sm text-muted">{t("noRule")}</p> : (
          <Table>
            <thead><Tr><Th>{t("for")}</Th><Th>{t("on")}</Th><Th className="text-end">{t("price")}</Th>{edit ? <Th /> : null}</Tr></thead>
            <tbody>
              {rules.map((r) => (
                <Tr key={r.id}>
                  <Td>{r.customerId ? r.party : t("categoryLabel", { name: r.party })}</Td>
                  <Td>{r.targetKind === "all" ? t("target_all") : r.targetKind === "category" ? t("familyLabel", { name: r.target ?? "—" }) : r.target}</Td>
                  <Td className="text-end tabular-nums" dir="ltr">{r.kind === "FIXED_PRICE" ? formatMoney(r.value, locale) : `− ${formatNumber(r.value, locale, Number(r.value) % 1 ? 2 : 0)} %`}</Td>
                  {edit ? <Td className="text-end"><ConfirmAction label={t("delete")} title={t("deleteRule")} message={t("deleteRuleConfirm")} confirmLabel={t("delete")} variant="danger" action={deletePriceRuleAction} payload={{ id: r.id }} successMessage={t("ruleDeleted")} /></Td> : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
