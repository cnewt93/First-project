import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { chicagoDate, parseShipment } from "@/lib/order-status";
import { clearOrderRecord, saveShipment } from "@/lib/orders";
import { openOrder } from "../open-order";

export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const stage = dataStage(viewer);
  const order = await openOrder(stage, (await context.params).id);
  if (order instanceof Response) return order;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the shipment as JSON." }, { status: 400, headers: noStore });
  }
  const shipment = parseShipment(body, chicagoDate(new Date()));
  if ("error" in shipment) {
    return Response.json({ error: shipment.error }, { status: 400, headers: noStore });
  }
  if (!(await saveShipment(stage, order.id, shipment))) {
    return Response.json({ error: "This order changed. Reload the page and try again." }, { status: 409, headers: noStore });
  }
  return Response.json({ ok: true }, { headers: noStore });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const stage = dataStage(viewer);
  const order = await openOrder(stage, (await context.params).id);
  if (order instanceof Response) return order;

  await clearOrderRecord(stage, order.id, "order_shipments");
  return Response.json({ ok: true }, { headers: noStore });
}
