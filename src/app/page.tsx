import { headers } from "next/headers";
import { dataStage, viewerFromHeaders } from "@/lib/auth";
import { listProducts } from "@/lib/catalog";
import { CatalogOrder } from "./catalog-order";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Catalog</h1>
        <p className="mt-3 text-muted">Sign in to open the shared wholesale catalog.</p>
      </section>
    );
  }

  const products = await listProducts(dataStage(viewer));
  return (
    <CatalogOrder
      products={products}
      viewerName={viewer.name}
      simulated={viewer.simulated}
    />
  );
}
