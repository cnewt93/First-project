import Link from "next/link";
import { getAccessAccount, viewerCanUseCatalog } from "@/lib/access";
import { dataStage, isAdmin } from "@/lib/auth";
import { siteViewerForPage } from "@/lib/customer-session";
import { AccessRequest } from "./access-request";
import { CustomerRegister } from "./customer-register";

export const dynamic = "force-dynamic";

const steps = [
  { title: "Apply", text: "Send us your company and contact details." },
  { title: "Get approved", text: "We review your application and open the catalog with your pricing." },
  { title: "Order", text: "Enter quantities and submit. Payment details follow once the order is in." },
];

export default async function HomePage() {
  const viewer = await siteViewerForPage();
  const stage = viewer ? dataStage(viewer) : null;
  const approved = viewer ? await viewerCanUseCatalog(viewer) : false;
  const account = viewer && stage && !isAdmin(viewer) ? await getAccessAccount(stage, viewer.sub) : null;

  return (
    <>
      <section className="hero" data-theme="dark">
        <div className="container-wide hero-inner">
          <h1 className="hero-heading">Wholesale peptide supply for businesses</h1>
          <p className="lede">
            {approved
              ? "Open the catalog to see your pricing and place bulk orders."
              : "Apply for a trade account to see your pricing and place bulk orders."}
          </p>
          <div className="hero-cta">
            {approved ? (
              <Link className="btn" href="/catalog">
                Open catalog
              </Link>
            ) : (
              <a className="btn" href="#register">
                {account ? "View application" : "Apply for an account"}
              </a>
            )}
            {!viewer ? (
              <Link className="btn btn-ghost-light" href="/login">
                Log in
              </Link>
            ) : null}
          </div>
        </div>
        <img
          className="hero-image"
          src="/wholesale-stock.webp"
          alt="Trays of unlabelled vials and stacked plain cartons on a packing bench"
          width={1280}
          height={720}
          fetchPriority="high"
        />
      </section>

      <section className="container-wide py-[clamp(56px,7vw,96px)]" aria-labelledby="how-to-order">
        <h2 id="how-to-order" className="headline-sm">
          How to order
        </h2>
        <ol className="steps">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="step-number" aria-hidden="true">
                {index + 1}
              </span>
              <h3 className="card-title">{step.title}</h3>
              <p className="mt-1.5 text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="register" className="border-t border-line bg-gray-50 py-[clamp(56px,7vw,96px)]">
        <div className="container-page">
          <div className="mx-auto max-w-3xl">
            {!viewer ? (
              <CustomerRegister />
            ) : isAdmin(viewer) ? (
              <div className="form-card">
                <h2 className="headline-sm">Admin account</h2>
                <p className="mt-3 text-muted">You are signed in as an admin.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link className="btn" href="/catalog">
                    Open catalog
                  </Link>
                  <Link className="btn btn-quiet" href="/admin#access">
                    Review applications
                  </Link>
                </div>
              </div>
            ) : approved ? (
              <div className="form-card">
                <h2 className="headline-sm">Your account is approved</h2>
                <p className="mt-3 text-muted">You can order from the catalog at any time.</p>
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
                emailLocked={viewer.kind === "customer"}
              />
            )}
          </div>
        </div>
      </section>
    </>
  );
}
