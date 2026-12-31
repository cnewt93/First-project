import { notFound, redirect } from "next/navigation";
import { customerIsApproved, getCustomerOrder } from "@/lib/customer-account";
import { siteViewerForPage } from "@/lib/customer-session";
import { orderTotalCents } from "@/lib/orders";
import { getPaymentMethods } from "@/lib/payment";
import { parseId } from "@/lib/validate";
import { InvoiceView } from "../../../../invoice-view";

export const dynamic = "force-dynamic";

export default async function CustomerInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await siteViewerForPage();
  if (viewer?.kind !== "customer") redirect("/login");

  const id = parseId((await params).id);
  // Another customer's order, and any order while this account is not approved, is not found.
  const order = id && (await customerIsApproved(viewer)) ? await getCustomerOrder(viewer, id) : null;
  if (!order) notFound();

  const paymentMethods = await getPaymentMethods(viewer.stage, orderTotalCents(order));
  return (
    <InvoiceView
      order={order}
      paymentMethods={paymentMethods}
      trail={[{ label: "Home", href: "/" }, { label: "Account", href: "/account" }, { label: `Order ${order.id}` }]}
      back={{ href: "/account", label: "Back to your account" }}
      pdfHref={`/api/account/orders/${order.id}/invoice`}
      notice={
        order.status === "cancelled" ? (
          <p className="notice mb-6 print:hidden" role="status">
            This order was cancelled. Nothing is due on it.
          </p>
        ) : null
      }
    />
  );
}
