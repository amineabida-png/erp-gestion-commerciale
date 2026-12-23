import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { loadForPage, pageContext } from "@/platform/actions/page";
import type { Locale } from "@/platform/i18n/config";
import { listPosRegistersSpec } from "@/modules/pos/specs";
import { PosScreen } from "./pos-screen";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("pos"))("title") };
}

export default async function PosPage() {
  const ctx = await pageContext("/pos");
  const registers = await loadForPage(listPosRegistersSpec, {}, ctx);
  return <PosScreen registers={registers} locale={(await getLocale()) as Locale} canViewTickets={ctx.permissions.has("pos.tickets.view")} />;
}
