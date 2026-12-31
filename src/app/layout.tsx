import type { Metadata } from "next";
import Link from "next/link";
import { siteViewerForPage } from "@/lib/customer-session";
import { CustomerLogout } from "./customer-logout";
import "./globals.css";

export const metadata: Metadata = {
  title: "Orbitrex wholesale orders",
  description: "Orbitrex Peptides wholesale ordering and account registration.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const loggedIn = (await siteViewerForPage())?.kind === "customer";
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <header className="border-b border-line bg-card">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4">
            <Link href="/" className="flex items-center gap-3">
              <img src="/orbitrex-peptides.png" alt="Orbitrex Peptides" className="h-10 w-auto" />
              <span className="hidden text-sm font-semibold tracking-tight sm:inline">Wholesale orders</span>
            </Link>
            <nav className="flex gap-4 whitespace-nowrap text-sm">
              <Link href="/" className="text-muted hover:text-ink">
                Home
              </Link>
              <Link href="/catalog" className="text-muted hover:text-ink">
                Catalog
              </Link>
              {loggedIn ? (
                <CustomerLogout className="text-muted hover:text-ink" />
              ) : (
                <>
                  <Link href="/#register" className="text-muted hover:text-ink">
                    Register
                  </Link>
                  <Link href="/login" className="text-muted hover:text-ink">
                    Log in
                  </Link>
                </>
              )}
              <Link href="/admin" className="text-muted hover:text-ink">
                Admin
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-5 py-8">{children}</main>
      </body>
    </html>
  );
}
