import { headers } from "next/headers";
import Link from "next/link";
import { viewerCanUseCatalog } from "@/lib/access";
import { dataStage, viewerFromHeaders } from "@/lib/auth";
import { listProductsForViewer } from "@/lib/prices";
import { CatalogOrder } from "../catalog-order";
import { Icon, PageBand } from "../ui";

export const dynamic = "force-dynamic";

const trail = [{ label: "Home", href: "/" }, { label: "Catalog" }];

function CatalogGate({ children }: { children: string }) {
  return (
    <>
      <PageBand trail={trail} />
      <div className="container-page page-section">
        <section className="empty-panel">
          <span className="icon-tile !size-14 !rounded-2xl">
            <Icon name="lock" />
          </span>
          <h1 className="headline">Catalog</h1>
          <p className="lede max-w-xl">{children}</p>
          <Link className="btn mt-2" href="/#register">
            Go to registration
          </Link>
        </section>
      </div>
    </>
  );
}

export default async function CatalogPage() {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer) {
    return <CatalogGate>Sign in and register before the wholesale catalog opens.</CatalogGate>;
  }

  if (!(await viewerCanUseCatalog(viewer))) {
    return <CatalogGate>The catalog opens after the wholesale operator approves this account.</CatalogGate>;
  }

  const products = await listProductsForViewer(viewer, dataStage(viewer));
  return (
    <>
      <PageBand trail={trail} wide />
      <CatalogOrder
        products={products}
        viewerName={viewer.name}
        simulated={viewer.simulated}
      />
    </>
  );
}
