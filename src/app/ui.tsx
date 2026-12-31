import Link from "next/link";
import type { ReactNode } from "react";

const iconPaths = {
  account:
    "M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z",
  close: "M6 18 18 6M6 6l12 12",
  menu: "M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5",
  sun: "M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z",
  moon: "M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z",
  monitor:
    "M9 17.25v1.007a3 3 0 0 1-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0 1 15 18.257V17.25m6-12V15a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 15V5.25m18 0A2.25 2.25 0 0 0 18.75 3H5.25A2.25 2.25 0 0 0 3 5.25m18 0V12a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 12V5.25",
} as const;

export function Icon({
  name,
  className,
  strokeWidth = 1.5,
}: {
  name: keyof typeof iconPaths;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={strokeWidth} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d={iconPaths[name]} />
    </svg>
  );
}

/** The logo PNG has a white background, so dark screens get a transparent, lighter copy. */
export function BrandLogo({ alt, className = "" }: { alt: string; className?: string }) {
  return (
    <>
      <img src="/orbitrex-peptides.png" alt={alt} width={329} height={83} className={`${className} dark:hidden`} />
      <img src="/orbitrex-peptides-dark.png" alt={alt} width={329} height={83} className={`${className} hidden dark:inline`} />
    </>
  );
}

export function PageBand({ trail, wide = false }: { trail: { label: string; href?: string }[]; wide?: boolean }) {
  return (
    <div className="page-band">
      <nav className={wide ? "container-wide" : "container-page"} aria-label="Breadcrumb">
        <ol>
          {trail.map((step) => (
            <li key={step.label} aria-current={step.href ? undefined : "page"}>
              {step.href ? <Link href={step.href}>{step.label}</Link> : step.label}
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}

/** A single centered form, for login and password pages. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="auth-page">
      <section className="form-card">{children}</section>
    </div>
  );
}
