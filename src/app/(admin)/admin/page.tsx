import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ADMIN_NAV } from "./nav";

export default async function AdminHome() {
  const t = await getTranslations("admin");
  const items = ADMIN_NAV.map((n) => ({ href: n.href, icon: n.icon, title: t(n.key), text: t(`${n.key}Description`) }));
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((i) => (
          <Link key={i.href} href={i.href}>
            <Card className="flex gap-4 p-5 transition-colors hover:border-accent">
              <i.icon className="h-6 w-6 text-accent" aria-hidden />
              <div><p className="font-semibold">{i.title}</p><p className="mt-1 text-sm text-muted">{i.text}</p></div>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
