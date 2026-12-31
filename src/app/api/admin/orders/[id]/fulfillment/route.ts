import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { getOrder } from "@/lib/orders";
import { fulfillmentPdf } from "@/lib/pdf";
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
  const order = await getOrder(dataStage(viewer), id);
  if (!order) {
    return Response.json({ error: "Unknown order." }, { status: 404, headers: noStore });
  }
  const pdf = await fulfillmentPdf(order);
  return new Response(Buffer.from(pdf), {
    headers: {
      ...noStore,
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="fulfillment-${order.id}.pdf"`,
    },
  });
}
