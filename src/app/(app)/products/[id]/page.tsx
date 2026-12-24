import Link from "next/link";
import { AttachmentsCard } from "@/components/attachments/attachments-card";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { getProductSpec, listVatOptionsSpec } from "@/modules/catalog/products/specs";
import { listCategoriesSpec } from "@/modules/catalog/categories/specs";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { ProductForm } from "../product-form";
import { ProductStatusAction } from "../product-status-action";

function Item({ label, value, ltr }: { label: string; value: string | null; ltr?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm" dir={ltr && value ? "ltr" : undefined}>{value ?? "—"}</dd>
    </div>
  );
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await pageContext(`/products/${id}`);
  const t = await getTranslations("products");
  const tu = await getTranslations("units");
  const locale = (await getLocale()) as Locale;
  const p = await loadForPage(getProductSpec, { id }, ctx);
  const vatOptions = await loadForPage(listVatOptionsSpec, {}, ctx);
  const canUpdate = ctx.permissions.has("catalog.products.update") && p.active;
  const canArchive = ctx.permissions.has("catalog.products.delete");
  const canSeeCost = ctx.permissions.has("catalog.costs.view");
  const allCategories = ctx.permissions.has("catalog.categories.view") ? await loadForPage(listCategoriesSpec, {}, ctx) : [];
  // Archived categories are not offered, except the one the product already has.
  const categories = allCategories.filter((c) => c.active || c.id === p.categoryId).map((c) => ({ id: c.id, label: `${c.code} — ${c.name}` }));
  const vat = vatOptions.find((o) => o.code === p.vatCode);

  return (
    <>
      <PageHeader
        title={canUpdate ? `${t("editTitle")} — ${p.name}` : p.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs" dir="ltr">{p.reference}</span>
            <Badge tone="info">{t(`kind_${p.kind}`)}</Badge>
            {p.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("archived")}</Badge>}
          </span>
        }
        actions={
          <>
            <Link href="/products" className={buttonClass("ghost")}>{t("backToList")}</Link>
            {canArchive ? <ProductStatusAction id={p.id} active={p.active} /> : null}
          </>
        }
      />
      <Card>
        <CardBody>
          {canUpdate ? (
            <ProductForm mode="edit" product={p} categories={categories} vatOptions={vatOptions} canSeeCost={canSeeCost} />
          ) : (
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Item label={t("category")} value={p.categoryName} />
              <Item label={t("unit")} value={tu(p.unit)} />
              <Item label={t("brand")} value={p.brand} />
              <Item label={t("barcode")} value={p.barcode} ltr />
              <Item label={t("vat")} value={vat ? (vat.label[locale] ?? vat.label.fr ?? p.vatCode) : p.vatCode} />
              <Item label={t("salePriceHt")} value={formatMoney(p.salePriceHt, locale)} />
              {canSeeCost ? <Item label={t("purchasePriceHt")} value={p.purchasePriceHt ? formatMoney(p.purchasePriceHt, locale) : null} /> : null}
              <div className="sm:col-span-2 lg:col-span-3"><Item label={t("description")} value={p.description} /></div>
            </dl>
          )}
        </CardBody>
      </Card>
      <AttachmentsCard ctx={ctx} target="product" entityId={p.id} />
    </>
  );
}
