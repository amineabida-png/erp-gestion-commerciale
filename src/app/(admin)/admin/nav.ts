import { Building2, Layers, Receipt, Store, LifeBuoy, Percent, type LucideIcon } from "lucide-react";

/** Admin space sections, shared by the header and the home page. Each phase-2 task adds its own entry. */
export const ADMIN_NAV: readonly { href: string; key: string; icon: LucideIcon }[] = [
  { href: "/admin/tenants", key: "tenants", icon: Store },
  { href: "/admin/vouchers", key: "vouchers", icon: Receipt },
  { href: "/admin/settings", key: "settings", icon: Building2 },
  { href: "/admin/plans", key: "plans", icon: Layers },
  { href: "/admin/fiscal", key: "fiscal", icon: Percent },
  { href: "/admin/support", key: "support", icon: LifeBuoy },
];
