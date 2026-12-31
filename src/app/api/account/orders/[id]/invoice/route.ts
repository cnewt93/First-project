import { noStore } from "@/lib/auth";
import { customerIsApproved, getCustomerOrder, notFound, requireCustomer } from "@/lib/customer-account";
import { orderTotalCents } from "@/lib/orders";
import { getPaymentMethods } from "@/lib/payment";
import { invoicePdf } from "@/lib/pdf";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

// Another customer's order, and any order while this account is not approved, is a 404.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireCustomer(request);
  if (viewer instanceof Response) return viewer;
  const id = parseId((await context.params).id);
  if (!id || !(await customerIsApproved(viewer))) return notFound();
  const order = await getCustomerOrder(viewer, id);
  if (!order) return notFound();

  const pdf = await invoicePdf(order, await getPaymentMethods(viewer.stage, orderTotalCents(order)));
  return new Response(Buffer.from(pdf), {
    headers: {
      ...noStore,
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="invoice-${order.id}.pdf"`,
    },
  });
}
