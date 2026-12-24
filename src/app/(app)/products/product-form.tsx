"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ActionForm } from "@/components/ui/action-form";
import { FormField, Input, Select, Textarea } from "@/components/ui/form-field";
import { createProductAction, updateProductAction } from "@/modules/catalog/products/actions";
import type { ProductDetail, VatOption } from "@/modules/catalog/products/specs";
import { UNITS } from "@/modules/catalog/units";

type Option = { id: string; label: string };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function ProductForm({ mode, product, categories, vatOptions, canSeeCost, defaultKind = "STOCK" }: {
  mode: "create" | "edit"; product?: ProductDetail; categories: Option[]; vatOptions: VatOption[]; canSeeCost: boolean; defaultKind?: "STOCK" | "SERVICE";
}) {
  const t = useTranslations("products");
  const tu = useTranslations("units");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const v = (k: keyof ProductDetail) => {
    const x = product?.[k];
    return x === null || x === undefined ? "" : String(x);
  };
  // A product may keep a VAT code retired since its creation: show it so the form does not silently change it.
  const vat = product && !vatOptions.some((o) => o.code === product.vatCode)
    ? [...vatOptions, { code: product.vatCode, label: { [locale]: product.vatCode }, ratePercent: "", status: "RETIRED" }]
    : vatOptions;

  return (
    <ActionForm
      action={mode === "create" ? createProductAction : updateProductAction}
      submitLabel={mode === "create" ? t("createSubmit") : tc("save")}
      successMessage={mode === "create" ? t("created") : tc("saved")}
      transform={(o) => (mode === "edit" ? { ...o, id: product!.id } : o)}
      onSuccess={() => router.push("/products")}
      className="space-y-6"
    >
      {(errors) => (
        <>
          <Section title={t("sectionGeneral")}>
            <FormField id="kind" label={t("kind")} errors={errors.kind} required>
              {(p) => (
                <Select {...p} name="kind" defaultValue={v("kind") || defaultKind}>
                  <option value="STOCK">{t("kind_STOCK")}</option>
                  <option value="SERVICE">{t("kind_SERVICE")}</option>
                </Select>
              )}
            </FormField>
            <FormField id="reference" label={t("reference")} help={t("referenceHelp")} errors={errors.reference} required>
              {(p) => <Input {...p} name="reference" defaultValue={v("reference")} dir="ltr" autoComplete="off" />}
            </FormField>
            <FormField id="name" label={t("name")} errors={errors.name} required>
              {(p) => <Input {...p} name="name" defaultValue={v("name")} />}
            </FormField>
            <FormField id="categoryId" label={t("category")} errors={errors.categoryId}>
              {(p) => (
                <Select {...p} name="categoryId" defaultValue={v("categoryId")}>
                  <option value="">{t("noCategory")}</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </Select>
              )}
            </FormField>
            <FormField id="unit" label={t("unit")} errors={errors.unit} required>
              {(p) => (
                <Select {...p} name="unit" defaultValue={v("unit") || "UNIT"}>
                  {UNITS.map((u) => <option key={u} value={u}>{tu(u)}</option>)}
                </Select>
              )}
            </FormField>
            <FormField id="brand" label={t("brand")} errors={errors.brand}>
              {(p) => <Input {...p} name="brand" defaultValue={v("brand")} />}
            </FormField>
            <FormField id="barcode" label={t("barcode")} errors={errors.barcode}>
              {(p) => <Input {...p} name="barcode" defaultValue={v("barcode")} dir="ltr" autoComplete="off" />}
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="description" label={t("description")} errors={errors.description}>
                {(p) => <Textarea {...p} name="description" defaultValue={v("description")} rows={3} />}
              </FormField>
            </div>
          </Section>

          <Section title={t("sectionPricing")}>
            <FormField id="vatCode" label={t("vat")} errors={errors.vatCode} required>
              {(p) => (
                <Select {...p} name="vatCode" defaultValue={v("vatCode") || (vat.find((o) => o.code === "VAT_20")?.code ?? "")}>
                  {vat.map((o) => (
                    <option key={o.code} value={o.code}>
                      {(o.label[locale] ?? o.label.fr ?? o.code) + (o.status === "UNVERIFIED" ? ` (${t("vatUnverified")})` : "")}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            <FormField id="salePriceHt" label={t("salePriceHt")} errors={errors.salePriceHt} required>
              {(p) => <Input {...p} name="salePriceHt" defaultValue={v("salePriceHt")} dir="ltr" inputMode="decimal" />}
            </FormField>
            {canSeeCost ? (
              <FormField id="purchasePriceHt" label={t("purchasePriceHt")} help={t("purchaseHelp")} errors={errors.purchasePriceHt}>
                {(p) => <Input {...p} name="purchasePriceHt" defaultValue={v("purchasePriceHt")} dir="ltr" inputMode="decimal" />}
              </FormField>
            ) : null}
          </Section>
          <Section title={t("sectionStock")}>
            <FormField id="tracking" label={t("tracking")} help={t("trackingHelp")} errors={errors.tracking}>
              {(p) => (
                <Select {...p} name="tracking" defaultValue={v("tracking") || "NONE"}>
                  {(["NONE", "LOT", "SERIAL"] as const).map((k) => <option key={k} value={k}>{t(`tracking_${k}`)}</option>)}
                </Select>
              )}
            </FormField>
            <FormField id="minStock" label={t("minStock")} help={t("minStockHelp")} errors={errors.minStock}>
              {(p) => <Input {...p} name="minStock" defaultValue={product?.minStock ? String(Number(product.minStock)) : ""} dir="ltr" inputMode="decimal" />}
            </FormField>
          </Section>
        </>
      )}
    </ActionForm>
  );
}
