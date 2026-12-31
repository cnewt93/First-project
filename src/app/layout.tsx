import type { Metadata } from "next";
import { JetBrains_Mono, Poppins } from "next/font/google";
import "./globals.css";
import { SiteFooter } from "./site-footer";
import { AccountLink, SiteHeader } from "./site-header";
import { Icon } from "./ui";

const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-poppins" });
const poppinsAccent = Poppins({ subsets: ["latin"], weight: "300", style: "italic", variable: "--font-poppins-accent" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" });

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
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${poppins.variable} ${poppinsAccent.variable} ${jetbrains.variable}`}
    >
      <body className="flex min-h-screen flex-col">
        <aside className="announcement-bar" aria-label="Pack size">
          Items are in 10 packs unless otherwise specified.
        </aside>
        <SiteHeader
          account={
            <AccountLink href="/admin">
              <Icon name="account" />
              Admin
            </AccountLink>
          }
        />
        <main className="flex-1">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
