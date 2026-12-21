"use client";

import { Toaster as Sonner, toast } from "sonner";
import { useLocale } from "next-intl";

export function Toaster() {
  const locale = useLocale();
  return <Sonner dir={locale === "ar" ? "rtl" : "ltr"} position={locale === "ar" ? "bottom-left" : "bottom-right"} richColors closeButton />;
}

export { toast };
