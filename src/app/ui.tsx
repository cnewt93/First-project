import Link from "next/link";
import type { ReactNode } from "react";

const iconPaths = {
  account:
    "M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z",
  approval: "M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  arrow: "m4.5 19.5 15-15m0 0H8.25m11.25 0v11.25",
  catalog:
    "M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z",
  close: "M6 18 18 6M6 6l12 12",
  lock: "M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z",
  menu: "M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5",
  order:
    "M15.75 10.5V6a3.75 3.75 0 1 0-7.5 0v4.5m11.356-1.993 1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 0 1-1.12-1.243l1.264-12A1.125 1.125 0 0 1 5.513 7.5h12.974c.576 0 1.059.435 1.119 1.007Z",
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

export function Eyebrow({ number, children }: { number?: string; children: ReactNode }) {
  return (
    <p className="eyebrow">
      {number ? <span className="eyebrow-num">{number}</span> : null}
      {children}
    </p>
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

/** A form beside a dark brand panel. Used by the admin login; suits any sign-in or reset page. */
export function AuthPanel({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="split-panel split-panel-form-first">
      <div className="form-card">{children}</div>
      <div className="dark-surface" data-theme="dark">
        {aside}
      </div>
    </div>
  );
}

const VIALS = [
  ...[64, 132, 200, 268, 336].map((x) => ({ x, y: 62, scale: 0.86 })),
  ...[44, 122, 200, 278, 356].map((x) => ({ x, y: 118, scale: 1 })),
];

/** Unlabelled vials, two rows of five, standing in for the ten-pack. */
export function TenPackArt() {
  return (
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="vial-cap" x1="0" x2="1">
          <stop offset="0" stopColor="#0e3f23" />
          <stop offset="0.35" stopColor="#209d50" />
          <stop offset="1" stopColor="#12552d" />
        </linearGradient>
        <linearGradient id="vial-crimp" x1="0" x2="1">
          <stop offset="0" stopColor="#8f9a94" />
          <stop offset="0.35" stopColor="#f0f3f1" />
          <stop offset="1" stopColor="#7a857d" />
        </linearGradient>
        <linearGradient id="vial-glass" x1="0" x2="1">
          <stop offset="0" stopColor="#c3cec8" />
          <stop offset="0.22" stopColor="#f8faf9" />
          <stop offset="0.8" stopColor="#e6ece9" />
          <stop offset="1" stopColor="#aebbb4" />
        </linearGradient>
        <radialGradient id="vial-shadow">
          <stop offset="0" stopColor="#0a2618" stopOpacity="0.32" />
          <stop offset="1" stopColor="#0a2618" stopOpacity="0" />
        </radialGradient>
        <g id="vial">
          <ellipse cx="0" cy="133" rx="38" ry="8" fill="url(#vial-shadow)" />
          <rect x="-16" y="28" width="32" height="14" fill="url(#vial-glass)" />
          <path d="M-29 58c0-10 7-16 13-18h32c6 2 13 8 13 18v66a8 8 0 0 1-8 8h-42a8 8 0 0 1-8-8Z" fill="url(#vial-glass)" />
          <path d="M-26 112h52v11a6 6 0 0 1-6 6h-40a6 6 0 0 1-6-6Z" fill="#fff" />
          <rect x="-29" y="64" width="58" height="42" fill="#fff" />
          <rect x="-29" y="64" width="58" height="5" fill="#209d50" />
          <rect x="-20" y="78" width="26" height="4" rx="2" fill="#cdd5cf" />
          <rect x="-20" y="88" width="38" height="4" rx="2" fill="#e3e8e5" />
          <rect x="-19" y="16" width="38" height="16" rx="2" fill="url(#vial-crimp)" />
          <rect x="-21" y="0" width="42" height="18" rx="4" fill="url(#vial-cap)" />
          <rect x="-22" y="52" width="4" height="66" rx="2" fill="#fff" opacity="0.7" />
        </g>
      </defs>
      {VIALS.map((vial) => (
        <use key={`${vial.x}-${vial.y}`} href="#vial" transform={`translate(${vial.x} ${vial.y}) scale(${vial.scale})`} />
      ))}
    </svg>
  );
}
