import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { getOrder, orderTotalCents } from "@/lib/orders";
import { getPaymentMethods } from "@/lib/payment";
import { invoicePdf } from "@/lib/pdf";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json({ error: "Unknown order." }, { status: 404, headers: noStore });
  }
  const stage = dataStage(viewer);
  const order = await getOrder(stage, id);
  if (!order) {
    return Response.json({ error: "Unknown order." }, { status: 404, headers: noStore });
  }
  const pdf = await invoicePdf(order, await getPaymentMethods(stage, orderTotalCents(order)));
  return new Response(Buffer.from(pdf), {
    headers: {
      ...noStore,
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="invoice-${order.id}.pdf"`,
    },
  });
}
