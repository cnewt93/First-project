import { noStore } from "@/lib/auth";
import { getOrder } from "@/lib/orders";
import type { Order } from "@/lib/types";
import { parseId } from "@/lib/validate";

// The order whose payment or shipment is about to change, or the refusal to send back.
export async function openOrder(stage: string, rawId: string): Promise<Order | Response> {
  const id = parseId(rawId);
  const order = id ? await getOrder(stage, id) : null;
  if (!order) {
    return Response.json({ error: "Unknown order." }, { status: 404, headers: noStore });
  }
  if (order.status === "cancelled") {
    return Response.json(
      { error: "This order is cancelled. Restore it before changing payment or shipping." },
      { status: 409, headers: noStore },
    );
  }
  return order;
}
