import { headers } from "next/headers";
import Link from "next/link";
import { getAccessAccount, viewerCanUseCatalog } from "@/lib/access";
import { dataStage, isAdmin, viewerFromHeaders } from "@/lib/auth";
import { AccessRequest } from "./access-request";
import { Eyebrow, Icon, TenPackArt } from "./ui";

export const dynamic = "force-dynamic";

const steps = [
  {
    icon: "approval",
    title: "Approval",
    text: "Registration is a request. The operator approves access and can set a custom price for that account.",
  },
  {
    icon: "catalog",
    title: "Catalog",
    text: "Approved accounts see product names, SKUs, and the price set for that account.",
  },
  {
    icon: "order",
    title: "Orders",
    text: "A counterparty enters the company, a contact, and quantities, then submits the order for review.",
  },
] as const;

const facts = [
  { label: "Unless otherwise specified", value: "10 packs" },
  { label: "Catalog access", value: "By approval" },
  { label: "Pricing", value: "Per account" },
  { label: "Payment details", value: "After order" },
];

export default async function HomePage() {
  const viewer = await viewerFromHeaders(await headers());
  const stage = viewer ? dataStage(viewer) : null;
  const approved = viewer ? await viewerCanUseCatalog(viewer) : false;
  const account = viewer && stage && !isAdmin(viewer) ? await getAccessAccount(stage, viewer.sub) : null;

  return (
    <>
      <section className="hero" data-theme="dark">
        <div className="container-wide hero-inner">
          <div className="hero-copy">
            <p className="hero-eyebrow">Orbitrex Peptides wholesale</p>
            <h1 className="hero-heading">
              Wholesale ordering for <span className="accent">approved</span> accounts.
            </h1>
            <p className="lede max-w-xl">
              Approved counterparties review the catalog, send an order, and receive payment details after the order is submitted.
            </p>
            <div className="hero-cta mt-10 flex flex-wrap gap-3.5">
              {approved ? (
                <Link className="btn" href="/catalog">
                  Open catalog
                  <Icon name="arrow" className="arrow-icon" strokeWidth={2} />
                </Link>
              ) : (
                <a className="btn" href="#register">
                  Register for access
                  <Icon name="arrow" className="arrow-icon" strokeWidth={2} />
                </a>
              )}
              <a className="btn btn-ghost-light" href="#how-it-works">
                How it works
              </a>
            </div>
            <ul className="hero-trust">
              <li>Approved accounts only</li>
              <li>Account pricing</li>
              <li>Operator order review</li>
            </ul>
          </div>

          <div className="spec-card">
            <span className="chip">{approved ? "Catalog open" : "Opens after approval"}</span>
            <div className="spec-card-image">
              <TenPackArt />
            </div>
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="meta-label">Pack size</p>
                <p className="mt-1 text-xl font-semibold tracking-tight text-white">10 packs</p>
              </div>
              <p className="max-w-36 text-right text-xs text-white/70">Unless otherwise specified</p>
            </div>
            <dl className="spec-grid">
              <div>
                <dt>Step 1</dt>
                <dd>Register</dd>
              </div>
              <div>
                <dt>Step 2</dt>
                <dd>Approval</dd>
              </div>
              <div>
                <dt>Step 3</dt>
                <dd>Order</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <section className="border-b border-line" aria-label="Wholesale terms">
        <dl className="container-page fact-strip">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="meta-label">{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="how-it-works" className="border-b border-line bg-gray-50 py-[clamp(72px,9vw,128px)]">
        <div className="container-page">
          <Eyebrow number="01">How it works</Eyebrow>
          <h2 className="headline mt-4 max-w-3xl">
            From registration to <span className="accent">order</span>
          </h2>
          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step.title} className="card card-lift p-7">
                <div className="flex items-start justify-between">
                  <span className="icon-tile">
                    <Icon name={step.icon} />
                  </span>
                  <span className="font-mono text-[13px] font-medium tracking-widest text-green-600">→ 0{index + 1}</span>
                </div>
                <h3 className="card-title mt-8">{step.title}</h3>
                <p className="mt-2 text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="container-page py-[clamp(72px,9vw,128px)]">
        <div className="split-panel">
          <div className="dark-surface" data-theme="dark">
            <Eyebrow number="02">Access</Eyebrow>
            <p className="headline-sm mt-5 text-white">
              Access opens after <span className="accent">approval</span>.
            </p>
            <p className="lede mt-4 !text-base">The catalog stays closed until the wholesale operator approves the account.</p>
            <ul className="check-list mt-8">
              <li>Register the company and contact</li>
              <li>The operator approves the account</li>
              <li>The catalog and account prices open</li>
            </ul>
          </div>

      <section id="register">
        {!viewer ? (
          <div className="form-card">
            <p className="eyebrow">Registration</p>
            <h2 className="headline-sm mt-3">Create a wholesale account</h2>
            <p className="mt-3 max-w-2xl text-muted">
              Sign in, then register the company and contact. That registration is the account request. The catalog opens after approval.
            </p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <label className="field">
                Company
                <input className="input" disabled />
              </label>
              <label className="field">
                Contact
                <input className="input" disabled />
              </label>
              <label className="field">
                Email
                <input className="input" disabled />
              </label>
              <label className="field">
                Phone
                <input className="input" disabled />
              </label>
            </div>
          </div>
        ) : isAdmin(viewer) ? (
          <div className="form-card">
            <p className="eyebrow">Registration</p>
            <h2 className="headline-sm mt-3">Operator account</h2>
            <p className="mt-3 text-muted">This signed-in account can open the catalog and review access requests in admin.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link className="btn" href="/catalog">
                Open catalog
              </Link>
              <Link className="btn btn-quiet" href="/admin#access">
                Review registrations
              </Link>
            </div>
          </div>
        ) : approved ? (
          <div className="form-card">
            <p className="eyebrow">Registration</p>
            <h2 className="headline-sm mt-3">Access approved</h2>
            <p className="mt-3 text-muted">This account can open the wholesale catalog and submit an order.</p>
            <Link className="btn mt-6" href="/catalog">
              Open catalog
            </Link>
          </div>
        ) : (
          <AccessRequest
            account={account}
            viewerName={viewer.name}
            viewerEmail={viewer.email}
            simulated={viewer.simulated}
          />
        )}
      </section>
        </div>
      </div>
    </>
  );
}
