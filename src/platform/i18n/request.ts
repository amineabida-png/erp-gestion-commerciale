import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "./config";

// Locale comes from a cookie (no URL prefix): an ERP has no SEO need and URLs stay stable.
// An explicit locale (getTranslations({ locale })) wins: printable documents are issued in the document's language.
export default getRequestConfig(async ({ locale: requested }) => {
  const value = isLocale(requested) ? requested : (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(value) ? value : defaultLocale;
  return {
    locale,
    timeZone: "Africa/Casablanca",
    messages: (await import(`../../../messages/${locale}.json`)).default,
  };
});
