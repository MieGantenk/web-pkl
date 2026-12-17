import type { Metadata } from "next";
import Script from "next/script";
import { Plus_Jakarta_Sans, Sora } from "next/font/google";

import { Providers } from "./providers";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "Sistem PKL — SMK-IT As-Syifa",
    template: "%s — Sistem PKL",
  },
  description:
    "Sistem Informasi Praktik Kerja Lapangan SMK-IT As-Syifa Boarding School.",
  other: {
    "page-type": "software",
    "site-kind": "software",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="id"
      data-type="software"
      suppressHydrationWarning
      className={`${jakarta.variable} ${sora.variable}`}
    >
      <body className="min-h-dvh bg-canvas text-ink antialiased">
        <Providers>{children}</Providers>
        <Script id="pkl-theme-init" strategy="beforeInteractive">
          {`(function(){var theme="system";try{theme=localStorage.getItem("pkl-theme")||"system"}catch{}if(theme!=="light"&&theme!=="dark"){theme=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}var root=document.documentElement;root.classList.remove("light","dark");root.classList.add(theme);root.style.colorScheme=theme})()`}
        </Script>
      </body>
    </html>
  );
}
