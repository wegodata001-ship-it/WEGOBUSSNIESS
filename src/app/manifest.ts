import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "WEGO Business",
    short_name: "WEGO",
    description: "WEGO Business — מערכת ניהול המשרד",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    dir: "rtl",
    lang: "he",
    background_color: "#F9F5F0",
    theme_color: "#1E2B45",
    icons: [
      { src: "/brand/wego-logo-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/wego-logo-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/wego-logo-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/brand/wego-logo-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
