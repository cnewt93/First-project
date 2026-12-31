import { headers } from "next/headers";
import Link from "next/link";
import { viewerCanUseCatalog } from "@/lib/access";
import { dataStage, viewerFromHeaders } from "@/lib/auth";
import { listProductsForViewer } from "@/lib/prices";
import { CatalogOrder } from "../catalog-order";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Catalog</h1>
        <p className="mt-3 text-muted">Sign in and register before the wholesale catalog opens.</p>
        <Link className="mt-4 inline-block text-sm underline" href="/#register">
          Go to registration
        </Link>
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

  const products = await listProductsForViewer(viewer, dataStage(viewer));
  return (
    <CatalogOrder
      products={products}
      viewerName={viewer.name}
      simulated={viewer.simulated}
    />
  );
}
