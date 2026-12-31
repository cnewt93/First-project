import Link from "next/link";
import type { ReactNode } from "react";

const iconPaths = {
  account:
    "M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z",
  close: "M6 18 18 6M6 6l12 12",
  menu: "M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5",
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
