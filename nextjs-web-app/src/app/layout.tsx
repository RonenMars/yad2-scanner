import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";
import { HE } from "@/locales/he";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Yad2 Listings",
  description: "Read-only dashboard over scraped Yad2 rental listings",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="he"
      dir="rtl"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <Providers>
          <header className="sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur">
            <nav className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4">
              <Link
                href="/listings"
                className="font-semibold tracking-tight text-foreground"
              >
                {HE.nav.brand}
              </Link>
              <Link
                href="/listings"
                className="text-sm text-muted hover:text-foreground transition-colors"
              >
                {HE.nav.listings}
              </Link>
              <Link
                href="/dashboard"
                className="text-sm text-muted hover:text-foreground transition-colors"
              >
                {HE.nav.dashboard}
              </Link>
            </nav>
          </header>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
            {children}
          </main>
        </Providers>
      </body>
    </html>
  );
}
