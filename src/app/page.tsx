import { headers } from "next/headers";
import Link from "next/link";
import { getAccessAccount, viewerCanUseCatalog } from "@/lib/access";
import { dataStage, isAdmin, viewerFromHeaders } from "@/lib/auth";
import { AccessRequest } from "./access-request";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const viewer = await viewerFromHeaders(await headers());
  const stage = viewer ? dataStage(viewer) : null;
  const approved = viewer ? await viewerCanUseCatalog(viewer) : false;
  const account = viewer && stage && !isAdmin(viewer) ? await getAccessAccount(stage, viewer.sub) : null;

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-line bg-card p-6 sm:p-8">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-accent">Orbitrex Peptides</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight">Wholesale ordering for approved accounts</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted">
          This site is the wholesale desk for Orbitrex Peptides. Approved counterparties review the catalog, send an order, and receive payment details after the order is submitted.
        </p>
        <p className="mt-3 max-w-2xl text-muted">
          Items are in 10 packs unless otherwise specified. The catalog stays closed until the wholesale operator approves the account.
        </p>
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          {approved ? (
            <Link className="rounded-lg bg-accent px-4 py-2 text-accent-ink" href="/catalog">
              Open catalog
            </Link>
          ) : (
            <a className="rounded-lg bg-accent px-4 py-2 text-accent-ink" href="#register">
              Register for access
            </a>
          )}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border border-line bg-card p-5">
          <h2 className="font-semibold">Catalog</h2>
          <p className="mt-2 text-sm text-muted">Approved accounts see product names, SKUs, and the price set for that account.</p>
        </article>
        <article className="rounded-2xl border border-line bg-card p-5">
          <h2 className="font-semibold">Orders</h2>
          <p className="mt-2 text-sm text-muted">A counterparty enters the company, a contact, and quantities, then submits the order for review.</p>
        </article>
        <article className="rounded-2xl border border-line bg-card p-5">
          <h2 className="font-semibold">Approval</h2>
          <p className="mt-2 text-sm text-muted">Registration is a request. The operator approves access and can set a custom price for that account.</p>
        </article>
      </section>

      <section id="register" className="scroll-mt-6">
        {!viewer ? (
          <div className="rounded-2xl border border-line bg-card p-6">
            <p className="text-sm text-muted">Registration</p>
            <h2 className="mt-1 text-2xl font-semibold">Create a wholesale account</h2>
            <p className="mt-3 max-w-2xl text-muted">
              Sign in, then register the company and contact. That registration is the account request. The catalog opens after approval.
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Company
                <input className="rounded-lg border border-line bg-paper px-3 py-2" disabled />
              </label>
              <label className="grid gap-1 text-sm">
                Contact
                <input className="rounded-lg border border-line bg-paper px-3 py-2" disabled />
              </label>
              <label className="grid gap-1 text-sm">
                Email
                <input className="rounded-lg border border-line bg-paper px-3 py-2" disabled />
              </label>
              <label className="grid gap-1 text-sm">
                Phone
                <input className="rounded-lg border border-line bg-paper px-3 py-2" disabled />
              </label>
            </div>
          </div>
        ) : isAdmin(viewer) ? (
          <div className="rounded-2xl border border-line bg-card p-6">
            <p className="text-sm text-muted">Registration</p>
            <h2 className="mt-1 text-2xl font-semibold">Operator account</h2>
            <p className="mt-3 text-muted">This signed-in account can open the catalog and review access requests in admin.</p>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              <Link className="rounded-lg bg-accent px-4 py-2 text-accent-ink" href="/catalog">
                Open catalog
              </Link>
              <Link className="rounded-lg border border-line px-4 py-2" href="/admin#access">
                Review registrations
              </Link>
            </div>
          </div>
        ) : approved ? (
          <div className="rounded-2xl border border-line bg-card p-6">
            <p className="text-sm text-muted">Registration</p>
            <h2 className="mt-1 text-2xl font-semibold">Access approved</h2>
            <p className="mt-3 text-muted">This account can open the wholesale catalog and submit an order.</p>
            <Link className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 text-sm text-accent-ink" href="/catalog">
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
  );
}
