import { after } from "next/server";
import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { parseLineBatches } from "@/lib/batch-rules";
import { BatchProblem, saveLineBatches } from "@/lib/batches";
import { chicagoDate, parseShipment } from "@/lib/order-status";
import { changeShipment, clearShipment, OrderGone } from "@/lib/order-changes";
import { deliverStatusEmail } from "@/lib/order-emails";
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
  let saved;
  try {
    saved = await changeShipment(
      stage,
      order,
      shipment,
      body.notifyCustomer === false,
      async (query) => {
        if (changes.length > 0) await saveLineBatches(query, { stage, orderId: order.id, by: viewer.email, changes });
      },
      viewer.email,
    );
  } catch (error) {
    if (error instanceof OrderGone) {
      return Response.json({ error: "This order changed. Reload the page and try again." }, { status: 409, headers: noStore });
    }
    if (!(error instanceof BatchProblem)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
  }
  const email = saved.email;
  if (email) after(() => deliverStatusEmail(email));
  return Response.json({ ok: true }, { headers: noStore });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const stage = dataStage(viewer);
  const order = await openOrder(stage, (await context.params).id);
  if (order instanceof Response) return order;

  await clearShipment(stage, order.id, viewer.email);
  return Response.json({ ok: true }, { headers: noStore });
}
