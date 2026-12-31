"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { ThemeSwitch } from "./theme-switch";
import { BrandLogo, Icon } from "./ui";

const links: { href: string; label: string; signedOutOnly?: boolean }[] = [
  { href: "/", label: "Home" },
  { href: "/catalog", label: "Catalog" },
  { href: "/#register", label: "Apply", signedOutOnly: true },
];

export function AccountLink({ href, main = false, children }: { href: string; main?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const current = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link className={main ? "account-link account-link-main" : "account-link"} href={href} aria-current={current ? "page" : undefined}>
      {children}
    </Link>
  );
}

function NavLinks({ loggedIn }: { loggedIn: boolean }) {
  const pathname = usePathname();
  return links.filter((link) => !(loggedIn && link.signedOutOnly)).map((link) => (
    <Link key={link.href} className="nav-link" href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
      {link.label}
    </Link>
  ));
}

/** `account` holds the sign-in, account and admin links; it renders in the bar and in the mobile menu. */
export function SiteHeader({ account, loggedIn }: { account: ReactNode; loggedIn: boolean }) {
  const pathname = usePathname();
  const menu = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    menu.current?.close();
  }, [pathname]);

  return (
    <header className="site-header">
      <div className="container-wide header-inner">
        <Link href="/" className="header-logo">
          <BrandLogo alt="Orbitrex Peptides wholesale home" />
        </Link>
        <nav className="header-nav" aria-label="Main">
          <NavLinks loggedIn={loggedIn} />
        </nav>
        <div className="header-tools">
          <ThemeSwitch />
          <div className="header-account">{account}</div>
          <button className="menu-toggle" type="button" aria-label="Open menu" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>
            <Icon name="menu" />
          </button>
        </div>
      </div>
      <dialog
        ref={menu}
        className="mobile-menu"
        aria-label="Menu"
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (target === event.currentTarget || target.closest("a, .account-link")) menu.current?.close();
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <p className="eyebrow">Menu</p>
          <button className="menu-toggle" type="button" aria-label="Close menu" onClick={() => menu.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label="Mobile">
          <NavLinks loggedIn={loggedIn} />
          <div className="header-account">{account}</div>
        </nav>
      </dialog>
    </header>
  );
}
