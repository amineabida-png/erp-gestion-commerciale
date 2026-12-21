import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LifeBuoy, Percent } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";

export default async function AdminHome() {
  const t = await getTranslations("admin");
  const items = [
    { href: "/admin/fiscal", icon: Percent, title: t("fiscal"), text: t("fiscalDescription") },
    { href: "/admin/support", icon: LifeBuoy, title: t("support"), text: t("supportDescription") },
  ];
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
