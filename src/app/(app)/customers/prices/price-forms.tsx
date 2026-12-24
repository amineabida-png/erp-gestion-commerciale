"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Pencil, Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select } from "@/components/ui/form-field";
import { savePriceRuleAction, saveCustomerCategoryAction } from "@/modules/pricing/actions";
import type { PriceOptions } from "@/modules/pricing/specs";

type Option = { id: string; name: string };

export function CategoryForm({ category }: { category?: Option }) {
  const t = useTranslations("prices");
  const [open, setOpen] = useState(false);
  const title = category ? t("renameCategory") : t("newCategory");
  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} description={t("categoryHelp")}
      trigger={category ? <Button size="sm" variant="ghost"><Pencil className="h-4 w-4" aria-hidden />{t("rename")}</Button> : <Button size="sm" variant="secondary"><Plus className="h-4 w-4" aria-hidden />{t("newCategory")}</Button>}>
      <ActionForm action={saveCustomerCategoryAction} submitLabel={t("save")} successMessage={t("categorySaved")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            {category ? <input type="hidden" name="id" value={category.id} /> : null}
            <FormField id="name" label={t("categoryName")} errors={errors.name} required>{(p) => <Input {...p} name="name" defaultValue={category?.name ?? ""} maxLength={80} />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function RuleForm({ options, categories }: { options: PriceOptions; categories: Option[] }) {
  const t = useTranslations("prices");
  const [open, setOpen] = useState(false);
  const [party, setParty] = useState<"customer" | "category">("customer");
  const [target, setTarget] = useState<"product" | "category" | "all">("product");
  const [kind, setKind] = useState<"FIXED_PRICE" | "DISCOUNT_PERCENT">("FIXED_PRICE");
  const fixedAllowed = target === "product";
  return (
    <Dialog open={open} onOpenChange={setOpen} title={t("newRule")} description={t("ruleHelp")} trigger={<Button size="sm"><Plus className="h-4 w-4" aria-hidden />{t("newRule")}</Button>}>
      <ActionForm action={savePriceRuleAction} submitLabel={t("save")} successMessage={t("ruleSaved")} onSuccess={() => setOpen(false)}>
        {(errors) => (
          <>
            <FormField id="partyType" label={t("partyType")} errors={errors.partyType}>
              {(p) => <Select {...p} name="partyType" value={party} onChange={(e) => setParty(e.target.value as typeof party)}><option value="customer">{t("party_customer")}</option><option value="category" disabled={categories.length === 0}>{t("party_category")}</option></Select>}
            </FormField>
            {party === "customer" ? (
              <FormField id="customerId" label={t("customer")} errors={errors.customerId} required>
                {(p) => <Select {...p} name="customerId" defaultValue=""><option value="" disabled>{t("choose")}</option>{options.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
              </FormField>
            ) : (
              <FormField id="customerCategoryId" label={t("customerCategory")} errors={errors.customerCategoryId} required>
                {(p) => <Select {...p} name="customerCategoryId" defaultValue=""><option value="" disabled>{t("choose")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
              </FormField>
            )}
            <FormField id="targetType" label={t("targetType")} errors={errors.targetType}>
              {(p) => <Select {...p} name="targetType" value={target} onChange={(e) => { const v = e.target.value as typeof target; setTarget(v); if (v !== "product") setKind("DISCOUNT_PERCENT"); }}>
                <option value="product">{t("target_product")}</option><option value="category">{t("target_category")}</option><option value="all">{t("target_all")}</option>
              </Select>}
            </FormField>
            {target === "product" ? (
              <FormField id="productId" label={t("product")} errors={errors.productId} required>
                {(p) => <Select {...p} name="productId" defaultValue=""><option value="" disabled>{t("choose")}</option>{options.products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
              </FormField>
            ) : target === "category" ? (
              <FormField id="productCategoryId" label={t("productCategory")} errors={errors.productCategoryId} required>
                {(p) => <Select {...p} name="productCategoryId" defaultValue=""><option value="" disabled>{t("choose")}</option>{options.productCategories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
              </FormField>
            ) : null}
            <FormField id="kind" label={t("kind")} errors={errors.kind}>
              {(p) => <Select {...p} name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="FIXED_PRICE" disabled={!fixedAllowed}>{t("kind_FIXED_PRICE")}</option><option value="DISCOUNT_PERCENT">{t("kind_DISCOUNT_PERCENT")}</option></Select>}
            </FormField>
            <FormField id="value" label={kind === "FIXED_PRICE" ? t("valuePrice") : t("valuePercent")} errors={errors.value} required>{(p) => <Input {...p} name="value" inputMode="decimal" dir="ltr" />}</FormField>
          </>
        )}
      </ActionForm>
    </Dialog>
  );
}
