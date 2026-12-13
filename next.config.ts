import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["firebase-admin", "jose", "jwks-rsa"],
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  async headers() {
    return [
      {
        // The service worker must always be fresh, or users stay on an old one.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/board", destination: "/work-board", permanent: false },
      { source: "/hours", destination: "/work-hours", permanent: false },
      { source: "/super-admin", destination: "/admin/businesses", permanent: false },
    ];
  },
};

export default nextConfig;
