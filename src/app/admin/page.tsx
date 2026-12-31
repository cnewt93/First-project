import { headers } from "next/headers";
import { dataStage, isAdmin, viewerFromHeaders } from "@/lib/auth";
import { listProducts } from "@/lib/catalog";
import { listCustomers } from "@/lib/customers";
import { listOrders } from "@/lib/orders";
import { getPaymentDetails } from "@/lib/payment";
import { AdminDesk } from "./admin-desk";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer || !isAdmin(viewer)) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <p className="text-sm text-muted">Locked page</p>
        <h1 className="mt-1 text-2xl font-semibold">Admin</h1>
        <p className="mt-3 text-muted">This page is locked. Admin is only for the wholesale operator.</p>
      </section>
    );
  }

  const stage = dataStage(viewer);
  const [products, orders, customers, paymentDetails] = await Promise.all([
    listProducts(stage),
    listOrders(stage),
    listCustomers(stage),
    getPaymentDetails(stage),
  ]);
  return (
    <AdminDesk
      products={products}
      orders={orders}
      customers={customers}
      paymentDetails={paymentDetails}
      viewerName={viewer.name}
      simulated={viewer.simulated}
    />
  );
}
