import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/platform/i18n/request.ts");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The dev badge sits over the sidebar collapse button (bottom corner) and intercepts clicks.
  devIndicators: false,
  // Logo uploads are capped at 1 MiB by the app; the transport limit leaves room for multipart overhead
  // so the app's own translated error is what the user sees.
  experimental: {
    serverActions: { bodySizeLimit: "6mb" }, // pièces jointes : 5 Mo au plus (vague D)
    // Dev only: React's debug channel rides the HMR WebSocket and holds hydration until it connects, so a page
    // reopened without network (point of sale offline) never starts. Production builds have no such channel; the
    // browser tests (E2E=1) switch it off to behave like them.
    ...(process.env.E2E === "1" ? { reactDebugChannel: false } : {}),
  },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  serverExternalPackages: ["pg", "nodemailer", "embedded-postgres"],
  async headers() {
    return [
      {
        // Point-of-sale service worker: always fetched fresh, allowed to control /pos.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Service-Worker-Allowed", value: "/pos" },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
