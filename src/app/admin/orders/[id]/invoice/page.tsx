import { headers } from "next/headers";
import Link from "next/link";
import { dataStage, isAdmin, viewerFromHeaders } from "@/lib/auth";
import { getOrder, orderTotalCents } from "@/lib/orders";
import { formatMoney, parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer || !isAdmin(viewer)) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Invoice</h1>
        <p className="mt-3 text-muted">This invoice is for the wholesale operator.</p>
      </section>
    );
  }

  const { id: rawId } = await params;
  const id = parseId(rawId);
  const order = id ? await getOrder(dataStage(viewer), id) : null;
  if (!order) {
    return (
      <section className="rounded-2xl border border-line bg-card p-6">
        <h1 className="text-2xl font-semibold">Invoice</h1>
        <p className="mt-3 text-muted">That order was not found.</p>
        <Link className="mt-4 inline-block text-sm underline" href="/admin">
          Back to admin
        </Link>
      </section>
    );
  }

  const total = orderTotalCents(order);
  return (
    <article className="rounded-2xl border border-line bg-card p-6">
      <p className="text-sm text-muted">Invoice</p>
      <h1 className="mt-1 text-3xl font-semibold">Order {order.id}</h1>
      <dl className="mt-4 grid gap-1 text-sm">
        <div>Company: {order.company}</div>
        <div>Contact: {order.contact_name}</div>
        {order.contact_email ? <div>Email: {order.contact_email}</div> : null}
        {order.contact_phone ? <div>Phone: {order.contact_phone}</div> : null}
        <div>Submitted: {order.created_at}</div>
      </dl>
      <table className="mt-6 w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-muted">
            <th className="py-2 font-medium">Item</th>
            <th className="py-2 font-medium">Quantity</th>
            <th className="py-2 font-medium">Price</th>
            <th className="py-2 font-medium">Line total</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line) => {
            const lineTotal =
              line.unit_price_cents === null ? null : line.unit_price_cents * line.quantity;
            return (
              <tr key={line.id} className="border-b border-line/70">
                <td className="py-2">{line.product_name || ""}</td>
                <td className="py-2">{line.quantity}</td>
                <td className="py-2">{line.unit_price_cents === null ? "" : `$${formatMoney(line.unit_price_cents)}`}</td>
                <td className="py-2">{lineTotal === null ? "" : `$${formatMoney(lineTotal)}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-4 font-medium">{total === null ? "Total: prices not set" : `Total: $${formatMoney(total)}`}</p>
      <div className="mt-6 flex flex-wrap gap-3 text-sm">
        <a className="rounded-lg bg-accent px-3 py-2 text-accent-ink" href={`/api/admin/orders/${order.id}/invoice`}>
          Download invoice PDF
        </a>
        <Link className="rounded-lg border border-line px-3 py-2" href="/admin">
          Back to admin
        </Link>
      </div>
    </article>
  );
}
