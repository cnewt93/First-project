import Link from "next/link";
import type { ReactNode } from "react";
import { adminFromPage } from "@/lib/admin-session";
import { getOrder, orderTotalCents } from "@/lib/orders";
import { getPaymentMethods } from "@/lib/payment";
import { parseId } from "@/lib/validate";
import { InvoiceView } from "../../../../invoice-view";
import { PageBand } from "../../../../ui";

export const dynamic = "force-dynamic";

function InvoiceNotice({ children }: { children: ReactNode }) {
  return (
    <>
      <PageBand trail={[{ label: "Home", href: "/" }, { label: "Admin", href: "/admin" }, { label: "Invoice" }]} />
      <div className="container-page page-section">
        <section className="empty-panel">
          <h1 className="headline-sm">Invoice</h1>
          {children}
        </section>
      </div>
    </>
  );
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await adminFromPage();
  if (!admin) {
    return (
      <InvoiceNotice>
        <p className="text-muted">This invoice is for the wholesale operator.</p>
      </InvoiceNotice>
    );
  }

  const { id: rawId } = await params;
  const id = parseId(rawId);
  const stage = admin.stage;
  const order = id ? await getOrder(stage, id) : null;
  if (!order) {
    return (
      <InvoiceNotice>
        <p className="text-muted">That order was not found.</p>
        <Link className="btn btn-quiet" href="/admin">
          Back to admin
        </Link>
      </InvoiceNotice>
    );
  }

  const paymentMethods = await getPaymentMethods(stage, orderTotalCents(order));
  return (
    <InvoiceView
      order={order}
      paymentMethods={paymentMethods}
      trail={[
        { label: "Home", href: "/" },
        { label: "Admin", href: "/admin" },
        { label: "Orders", href: "/admin#orders" },
        { label: `Order ${order.id}` },
      ]}
      back={{ href: "/admin", label: "Back to admin" }}
      pdfHref={`/api/admin/orders/${order.id}/invoice`}
    />
  );
}
