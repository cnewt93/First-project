import Link from "next/link";
import { getAccessAccount, viewerCanUseCatalog } from "@/lib/access";
import { dataStage } from "@/lib/auth";
import { siteViewerForPage } from "@/lib/customer-session";
import { listProductsForViewer } from "@/lib/prices";
import { CatalogOrder } from "../catalog-order";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const viewer = await siteViewerForPage();
  if (!viewer) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Catalog</h1>
        <p className="mt-3 text-muted">Log in, or register for an account, before the wholesale catalog opens.</p>
        <div className="mt-4 flex gap-4 text-sm">
          <Link className="underline" href="/login">
            Log in
          </Link>
          <Link className="underline" href="/#register">
            Go to registration
          </Link>
        </div>
      </section>
    );
  }

  if (!(await viewerCanUseCatalog(viewer))) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Catalog</h1>
        <p className="mt-3 text-muted">The catalog opens after the wholesale operator approves this account.</p>
        <Link className="mt-4 inline-block text-sm underline" href="/#register">
          Go to registration
        </Link>
      </section>
    );
  }

  const stage = dataStage(viewer);
  const [products, account] = await Promise.all([
    listProductsForViewer(viewer, stage),
    getAccessAccount(stage, viewer.sub),
  ]);
  return (
    <CatalogOrder
      products={products}
      viewerName={viewer.name}
      simulated={viewer.simulated}
      account={account}
    />
  );
}
