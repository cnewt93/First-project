import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { isAdmin, viewerFromHeaders } from "@/lib/auth";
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
  const viewer = await viewerFromHeaders(await headers());
  const showAdmin = viewer ? isAdmin(viewer) : false;

  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <header className="border-b border-line bg-card">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
            <Link href="/" className="flex items-center gap-3">
              <img src="/orbitrex-peptides.png" alt="Orbitrex Peptides" className="h-10 w-auto" />
              <span className="hidden text-sm font-semibold tracking-tight sm:inline">Wholesale orders</span>
            </Link>
            <nav className="flex gap-4 text-sm">
              <Link href="/" className="text-muted hover:text-ink">
                Home
              </Link>
              <Link href="/catalog" className="text-muted hover:text-ink">
                Catalog
              </Link>
              <Link href="/#register" className="text-muted hover:text-ink">
                Register
              </Link>
              {showAdmin ? (
                <Link href="/admin" className="text-muted hover:text-ink">
                  Admin
                </Link>
              ) : null}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-5 py-8">{children}</main>
      </body>
    </html>
  );
}
