import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Contact, Plus } from "lucide-react";
import { loadForPage, pageContext } from "@/platform/actions/page";
import { listCustomersSpec } from "@/modules/crm/customers/specs";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/form-field";
import { Button, buttonClass } from "@/components/ui/button";

const STATUSES = ["active", "archived", "all"] as const;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await pageContext("/customers");
  const t = await getTranslations("customers");
  const tc = await getTranslations("common");
  const status = STATUSES.find((s) => s === sp.status) ?? "active";
  const q = (sp.q ?? "").slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { rows, total, pageSize } = await loadForPage(listCustomersSpec, { q, status, page }, ctx);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/customers?${new URLSearchParams({ ...(q ? { q } : {}), status, page: String(p) })}`;
  const canCreate = ctx.permissions.has("crm.customers.create");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={canCreate ? (
          <Link href="/customers/new" className={buttonClass()}>
            <Plus className="h-4 w-4" aria-hidden />{t("new")}
          </Link>
        ) : null}
      />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")} className="max-w-sm" />
        <Select name="status" defaultValue={status} aria-label={t("statusFilter")} className="max-w-48">
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{t("search")}</Button>
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={<Contact className="h-8 w-8" />} title={t("empty")} description={q ? t("emptySearch") : t("emptyText")} />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <thead>
              <Tr><Th>{t("code")}</Th><Th>{t("name")}</Th><Th>{t("kind")}</Th><Th>{t("ice")}</Th><Th>{t("phone")}</Th><Th>{t("city")}</Th><Th>{tc("status")}</Th></Tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <Tr key={c.id}>
                  <Td className="font-mono text-xs" dir="ltr">{c.code}</Td>
                  <Td><Link href={`/customers/${c.id}`} className="font-medium text-accent hover:underline">{c.name}</Link></Td>
                  <Td>{t(`kind_${c.kind}`)}</Td>
                  <Td className="font-mono text-sm" dir="ltr">{c.ice ?? tc("none")}</Td>
                  <Td className="text-sm" dir="ltr">{c.phone ?? tc("none")}</Td>
                  <Td>{c.city ?? tc("none")}</Td>
                  <Td>{c.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("archived")}</Badge>}</Td>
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
