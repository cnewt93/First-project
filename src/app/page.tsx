import { headers } from "next/headers";
import { getAccessAccount, viewerCanUseCatalog } from "@/lib/access";
import { dataStage, viewerFromHeaders } from "@/lib/auth";
import { listProductsForViewer } from "@/lib/prices";
import { AccessRequest } from "./access-request";
import { CatalogOrder } from "./catalog-order";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Catalog</h1>
        <p className="mt-3 text-muted">Sign in to request wholesale access.</p>
      </section>
    );
  }

  const stage = dataStage(viewer);
  if (!(await viewerCanUseCatalog(viewer))) {
    const account = await getAccessAccount(stage, viewer.sub);
    return (
      <AccessRequest
        account={account}
        viewerName={viewer.name}
        viewerEmail={viewer.email}
        simulated={viewer.simulated}
      />
    );
  }

  const products = await listProductsForViewer(viewer, stage);
  return (
    <CatalogOrder
      products={products}
      viewerName={viewer.name}
      simulated={viewer.simulated}
    />
  );
}
