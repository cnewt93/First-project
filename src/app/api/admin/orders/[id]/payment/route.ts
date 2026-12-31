import { after } from "next/server";
import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { changePayment } from "@/lib/order-changes";
import { deliverStatusEmail } from "@/lib/order-emails";
import { chicagoDate, orderTotalCents, parsePayment } from "@/lib/order-status";
import { clearOrderRecord } from "@/lib/orders";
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
    return Response.json({ error: "Send the payment as JSON." }, { status: 400, headers: noStore });
  }
  const payment = parsePayment(body, orderTotalCents(order), chicagoDate(new Date()));
  if ("error" in payment) {
    return Response.json({ error: payment.error }, { status: 400, headers: noStore });
  }
  const saved = await changePayment(stage, order, payment, body.notifyCustomer === false);
  if (!saved) {
    return Response.json({ error: "This order changed. Reload the page and try again." }, { status: 409, headers: noStore });
  }
  const email = saved.email;
  // The change is committed, and the operator does not wait for the mail server.
  if (email) after(() => deliverStatusEmail(email));
  return Response.json({ ok: true }, { headers: noStore });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const stage = dataStage(viewer);
  const order = await openOrder(stage, (await context.params).id);
  if (order instanceof Response) return order;

  await clearOrderRecord(stage, order.id, "order_payments");
  return Response.json({ ok: true }, { headers: noStore });
}
