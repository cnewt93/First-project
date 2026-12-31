import type { Metadata } from "next";
import { JetBrains_Mono, Poppins } from "next/font/google";
import { siteViewerForPage } from "@/lib/customer-session";
import { CustomerLogout } from "./customer-logout";
import "./globals.css";
import { SiteFooter } from "./site-footer";
import { AccountLink, SiteHeader } from "./site-header";
import { themeScript } from "./theme";
import { Icon } from "./ui";

const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-poppins" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  title: "Orbitrex Peptides wholesale",
  description: "Wholesale peptide supply for businesses. Apply for a trade account to see your pricing and place bulk orders.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const loggedIn = (await siteViewerForPage())?.kind === "customer";
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${poppins.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-screen flex-col">
        <aside className="announcement-bar" aria-label="Pack size">
          Items are in 10 packs unless otherwise specified.
        </aside>
        <SiteHeader
          loggedIn={loggedIn}
          account={
            <>
              <AccountLink href="/admin">Admin</AccountLink>
              {loggedIn ? (
                <>
                  <AccountLink href="/account" main>
                    <Icon name="account" />
                    Account
                  </AccountLink>
                  <CustomerLogout className="account-link" />
                </>
              ) : (
                <AccountLink href="/login" main>
                  <Icon name="account" />
                  Log in
                </AccountLink>
              )}
            </>
          }
        />
        <main className="flex-1">{children}</main>
        <SiteFooter loggedIn={loggedIn} />
      </body>
    </html>
  );
}
