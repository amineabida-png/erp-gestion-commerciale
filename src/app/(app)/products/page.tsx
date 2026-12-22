import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Package, Plus } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listProductsSpec, listVatOptionsSpec } from "@/modules/catalog/products/specs";
import { listCategoriesSpec } from "@/modules/catalog/categories/specs";
import { formatMoney } from "@/platform/i18n/format";
import type { Locale } from "@/platform/i18n/config";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";

const STATUSES = ["active", "archived", "all"] as const;
const KINDS = ["STOCK", "SERVICE"] as const;
const UUID = /^[0-9a-f-]{36}$/i;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string; categoryId?: string; kind?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/products");
  const t = await getTranslations("products");
  const tu = await getTranslations("units");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;
  const status = STATUSES.find((s) => s === sp.status) ?? "active";
  const kind = KINDS.find((k) => k === sp.kind);
  const categoryId = sp.categoryId && UUID.test(sp.categoryId) ? sp.categoryId : undefined;
  const q = (sp.q ?? "").slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listProductsSpec, { q, status, page, kind, categoryId }, ctx);
  const vat = await loadForPage(listVatOptionsSpec, {}, ctx);
  const categories = ctx.permissions.has("catalog.categories.view") ? await loadForPage(listCategoriesSpec, {}, ctx) : [];
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/products?${new URLSearchParams({ ...(q ? { q } : {}), status, ...(kind ? { kind } : {}), ...(categoryId ? { categoryId } : {}), page: String(p) })}`;
  const canCreate = ctx.permissions.has("catalog.products.create");
  const canSeeCost = ctx.permissions.has("catalog.costs.view");
  const vatLabel = (code: string) => {
    const o = vat.find((x) => x.code === code);
    return o ? (o.label[locale] ?? o.label.fr ?? code) : code;
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("pageDescription")}
        actions={canCreate ? <Link href="/products/new" className={buttonClass()}><Plus className="h-4 w-4" aria-hidden />{t("new")}</Link> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")} className="max-w-sm" />
        {categories.length ? (
          <Select name="categoryId" defaultValue={categoryId ?? ""} aria-label={t("categoryFilter")} className="max-w-56">
            <option value="">{t("allCategories")}</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        ) : null}
        <Select name="kind" defaultValue={kind ?? ""} aria-label={t("kindFilter")} className="max-w-48">
          <option value="">{t("allKinds")}</option>
          {KINDS.map((k) => <option key={k} value={k}>{t(`kind_${k}`)}</option>)}
        </Select>
        <Select name="status" defaultValue={status} aria-label={t("statusFilter")} className="max-w-40">
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{t("search")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<Package className="h-8 w-8" />} title={t("empty")} description={q || kind || categoryId ? t("emptySearch") : t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead>
              <Tr>
                <Th>{t("reference")}</Th><Th>{t("name")}</Th><Th>{t("kind")}</Th><Th>{t("category")}</Th><Th>{t("unit")}</Th><Th>{t("vat")}</Th>
                <Th className="text-end">{t("salePriceHt")}</Th>{canSeeCost ? <Th className="text-end">{t("purchasePriceHt")}</Th> : null}<Th>{tc("status")}</Th>
              </Tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <Tr key={p.id}>
                  <Td className="font-mono text-xs" dir="ltr">{p.reference}</Td>
                  <Td><Link href={`/products/${p.id}`} className="font-medium text-accent hover:underline">{p.name}</Link></Td>
                  <Td>{t(`kind_${p.kind}`)}</Td>
                  <Td>{p.categoryName ?? tc("none")}</Td>
                  <Td>{tu(p.unit)}</Td>
                  <Td className="whitespace-nowrap">{vatLabel(p.vatCode)}</Td>
                  <Td className="text-end tabular-nums">{formatMoney(p.salePriceHt, locale)}</Td>
                  {canSeeCost ? <Td className="text-end tabular-nums">{p.purchasePriceHt ? formatMoney(p.purchasePriceHt, locale) : tc("none")}</Td> : null}
                  <Td>{p.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("archived")}</Badge>}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border p-3 text-sm">
            {page > 1 ? <Link href={href(page - 1)} className="text-accent hover:underline">{tc("previous")}</Link> : <span />}
            <span className="text-muted">{t("total", { count: total })} · {tc("pageOf", { page, pages })}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-accent hover:underline">{tc("next")}</Link> : <span />}
          </div>
        </Card>
      )}
    </>
  );
}
