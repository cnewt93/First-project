import { headers } from "next/headers";
import { dataStage, isAdmin, viewerFromHeaders } from "@/lib/auth";
import { listProducts } from "@/lib/catalog";
import { listOrders } from "@/lib/orders";
import { AdminDesk } from "./admin-desk";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Admin</h1>
        <p className="mt-3 text-muted">Sign in to open the wholesale admin desk.</p>
      </section>
    );
  }
  if (!isAdmin(viewer)) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Admin</h1>
        <p className="mt-3 text-muted">This desk is for the wholesale operator.</p>
      </section>
    );
  }

  const stage = dataStage(viewer);
  const [products, orders] = await Promise.all([listProducts(stage), listOrders(stage)]);
  return (
    <AdminDesk
      products={products}
      orders={orders}
      viewerName={viewer.name}
      simulated={viewer.simulated}
    />
  );
}
