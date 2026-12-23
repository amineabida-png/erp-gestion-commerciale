import type { MetadataRoute } from "next";

// Installable sales screen: opens straight on the point of sale, full screen.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ERP Maroc — Point de vente",
    short_name: "Point de vente",
    start_url: "/pos",
    scope: "/pos",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}
