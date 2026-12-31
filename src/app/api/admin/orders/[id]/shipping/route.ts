import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { parseLineBatches } from "@/lib/batch-rules";
import { BatchProblem, saveLineBatches } from "@/lib/batches";
import { transaction } from "@/lib/db";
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
  // Batches are optional, and saved with the shipment or not at all.
  const changes = body.batches === undefined ? [] : parseLineBatches(body.batches);
  if ("error" in changes) {
    return Response.json({ error: changes.error }, { status: 400, headers: noStore });
  }
  try {
    await transaction(async (query) => {
      if (changes.length > 0) {
        await saveLineBatches(query, { stage, orderId: order.id, by: viewer.email, changes });
      }
      if (!(await saveShipment(stage, order.id, shipment, query))) {
        throw new BatchProblem(409, "This order changed. Reload the page and try again.");
      }
    });
  } catch (error) {
    if (!(error instanceof BatchProblem)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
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
