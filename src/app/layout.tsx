import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AppProviders } from "@/components/providers/app-providers";
import { APP_NAME } from "@/lib/env";
import { THEME_BOOT_SCRIPT } from "@/components/providers/theme-provider";
import "./globals.css";

// Fonts are bundled (src/fonts, SIL OFL 1.1) so the build never depends on Google Fonts.
// Same subsets and weights as before: Heebo — Hebrew + Latin, variable 100–900;
// Noto Sans Arabic — Arabic, 400–700.
const heebo = localFont({
  src: "../fonts/Heebo-Hebrew-Latin-wght.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-heebo",
  display: "swap",
});

const arabic = localFont({
  src: "../fonts/NotoSansArabic-Arabic-wght.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-arabic",
  display: "swap",
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "WEGO Business — מערכת ניהול המשרד",
  applicationName: "WEGO Business",
  appleWebApp: {
    capable: true,
    title: "WEGO",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f9f5f0" },
    { media: "(prefers-color-scheme: dark)", color: "#121a2b" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="he" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var l=localStorage.getItem("wego.language");if(l==="ar"||l==="he"){document.documentElement.lang=l;document.documentElement.dir="rtl"}var a=JSON.parse(localStorage.getItem("wego.accessibility")||"{}");var r=document.documentElement;if(a.fontScale)r.style.setProperty("--accessibility-font-scale",String(a.fontScale));if(a.highContrast)r.setAttribute("data-a11y-contrast","on");if(a.grayscale)r.setAttribute("data-a11y-gray","on");if(a.highlightLinks)r.setAttribute("data-a11y-links","on");if(a.largeCursor)r.setAttribute("data-a11y-cursor","on");if(a.reduceMotion)r.setAttribute("data-a11y-motion","on");if(a.readableFont)r.setAttribute("data-a11y-readable","on")}catch(e){}`,
          }}
        />
      </head>
      <body className={`${heebo.variable} ${arabic.variable} antialiased`}>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
