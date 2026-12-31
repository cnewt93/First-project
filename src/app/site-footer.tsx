import Link from "next/link";

export function SiteFooter({ loggedIn }: { loggedIn: boolean }) {
  const links = [
    { href: "/", label: "Home" },
    { href: "/catalog", label: "Catalog" },
    ...(loggedIn
      ? []
      : [
          { href: "/#register", label: "Apply for an account" },
          { href: "/login", label: "Log in" },
        ]),
    { href: "/admin", label: "Admin" },
  ];
  return (
    <footer className="site-footer" data-theme="dark">
      <div className="container-wide flex flex-col gap-10 py-14 md:flex-row md:items-center md:justify-between">
        <div>
          <span className="logo-plate">
            <img src="/orbitrex-peptides.png" alt="Orbitrex Peptides" width={329} height={83} className="h-11 w-auto" />
          </span>
          <p className="mt-4 text-sm text-white/70">Wholesale peptide supply for businesses.</p>
        </div>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-7 gap-y-3">
            {links.map((link) => (
              <li key={link.href}>
                <Link className="footer-link" href={link.href}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="container-wide">
        <p className="border-t border-white/15 py-6 text-[13px] text-white/65">© {new Date().getFullYear()} Orbitrex Peptides</p>
      </div>
    </footer>
  );
}
