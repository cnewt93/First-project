import Link from "next/link";
import type { ReactNode } from "react";
import { getAccessAccount, viewerCanUseCatalog } from "@/lib/access";
import { listAddresses } from "@/lib/addresses";
import { dataStage, isAdmin } from "@/lib/auth";
import { listCoasForViewer } from "@/lib/coas";
import { siteViewerForPage } from "@/lib/customer-session";
import { listProductsForViewer } from "@/lib/prices";
import { CatalogOrder } from "../catalog-order";
import { PageBand } from "../ui";

export const dynamic = "force-dynamic";

const trail = [{ label: "Home", href: "/" }, { label: "Catalog" }];

function CatalogGate({ text, children }: { text: string; children: ReactNode }) {
  return (
    <>
      <PageBand trail={trail} />
      <div className="container-page page-section">
        <section className="empty-panel">
          <h1 className="headline">Wholesale catalog</h1>
          <p className="lede max-w-xl">{text}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">{children}</div>
        </section>
      </div>
    </>
  );
}

export default async function CatalogPage() {
  const viewer = await siteViewerForPage();
  if (!viewer) {
    return (
      <CatalogGate text="Log in to see your pricing and place an order.">
        <Link className="btn" href="/login">
          Log in
        </Link>
        <Link className="btn btn-quiet" href="/#register">
          Apply for an account
        </Link>
      </CatalogGate>
    );
  }

  if (!(await viewerCanUseCatalog(viewer))) {
    return (
      <CatalogGate text="The catalog opens once your account is approved.">
        <Link className="btn" href="/#register">
          View application
        </Link>
      </CatalogGate>
    );
  }

  const stage = dataStage(viewer);
  const [products, account, coas, addresses] = await Promise.all([
    listProductsForViewer(viewer, stage),
    getAccessAccount(stage, viewer.sub),
    listCoasForViewer(stage, isAdmin(viewer) ? null : viewer.sub),
    viewer.kind === "customer" ? listAddresses(stage, viewer.sub) : null,
  ]);
  return (
    <>
      <PageBand trail={trail} wide />
      <CatalogOrder
        products={products}
        viewerName={viewer.name}
        simulated={viewer.simulated}
        account={account}
        coas={coas}
        addresses={addresses}
      />
    </>
  );
}
