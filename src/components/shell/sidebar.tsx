"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Building2, CalendarRange, ClipboardList, CreditCard, Hash, LayoutDashboard, LifeBuoy, MapPin, Percent, Puzzle, ShieldCheck, Users, Warehouse,
  Contact, Package, Tags, FileText, PackageCheck, Truck, Receipt, FileMinus, Wallet, Banknote, Boxes, BookOpen, ScanBarcode, ReceiptText,
  Factory, FileQuestion, ShoppingCart, PackageOpen, FileInput, FileX, HandCoins, Coins, Landmark, Award, BarChart3, BellRing, Upload, BadgePercent, KeyRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { NavIcon, NavSection } from "./nav-config";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard, company: Building2, branches: MapPin, warehouses: Warehouse, fiscalYears: CalendarRange,
  sequences: Hash, modules: Puzzle, members: Users, roles: ShieldCheck, audit: ClipboardList, taxes: Percent, support: LifeBuoy, subscription: CreditCard,
  customers: Contact, products: Package, categories: Tags,
  quotes: FileText, orders: PackageCheck, deliveries: Truck, invoices: Receipt, creditNotes: FileMinus, payments: Wallet, cash: Banknote, stock: Boxes, accounting: BookOpen, pos: ScanBarcode, posTickets: ReceiptText,
  suppliers: Factory, purchaseRequests: FileQuestion, purchaseOrders: ShoppingCart, purchaseReceipts: PackageOpen, purchaseInvoices: FileInput,
  purchaseCreditNotes: FileX, supplierPayments: HandCoins, expenses: Coins, vat: Landmark, commissions: Award,
  reports: BarChart3, dunning: BellRing, imports: Upload, prices: BadgePercent, apiKeys: KeyRound,
};

export function SidebarNav({ sections, collapsed, onNavigate }: { sections: NavSection[]; collapsed?: boolean; onNavigate?: () => void }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  // The most specific matching entry wins: /products/categories highlights "Catégories", not "Produits".
  const activeHref = sections
    .flatMap((s) => s.items.map((i) => i.href))
    .filter((h) => (h === "/" ? pathname === "/" : pathname === h || pathname.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label={t("label")} className="flex flex-col gap-6 px-3 py-4">
      {sections.map((section) => (
        <div key={section.key}>
          {!collapsed && section.key !== "main" ? (
            <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wide text-muted">{t(`section_${section.key}`)}</p>
          ) : null}
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const Icon = ICONS[item.key];
              const active = item.href === activeHref;
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? t(item.key) : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                      active ? "bg-accent-subtle text-accent" : "text-muted hover:bg-surface-2 hover:text-foreground",
                      collapsed && "justify-center px-2",
                    )}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden />
                    <span className={cn(collapsed && "sr-only")}>{t(item.key)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
