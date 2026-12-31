import Link from "next/link";

const columns = [
  {
    heading: "Wholesale",
    links: [
      { href: "/", label: "Home" },
      { href: "/catalog", label: "Catalog" },
      { href: "/#register", label: "Register" },
    ],
  },
  { heading: "Operator", links: [{ href: "/admin", label: "Admin" }] },
];

export function SiteFooter() {
  return (
    <footer className="site-footer" data-theme="dark">
      <div className="container-page grid gap-10 pt-16 pb-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr]">
        <div>
          <span className="logo-plate">
            <img src="/orbitrex-peptides.png" alt="Orbitrex Peptides" width={329} height={83} className="h-11 w-auto" />
          </span>
          <p className="mt-5 max-w-xs text-sm leading-relaxed text-white/70">
            The wholesale desk for Orbitrex Peptides. The catalog opens to approved accounts.
          </p>
        </div>
        {columns.map((column) => (
          <nav key={column.heading} aria-label={column.heading}>
            <h2 className="font-semibold">{column.heading}</h2>
            <ul className="mt-4 grid gap-3">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link className="footer-link" href={link.href}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container-page">
        <p className="border-t border-white/15 py-6 text-center text-[13px] text-white/65">
          © {new Date().getFullYear()} Orbitrex Peptides. Wholesale orders.
        </p>
      </div>
    </footer>
  );
}
