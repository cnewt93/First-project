import { after } from "next/server";
import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { changeStatus } from "@/lib/order-changes";
import { deliverStatusEmail } from "@/lib/order-emails";
import { getOrder } from "@/lib/orders";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const id = parseId((await context.params).id);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const status = body?.status;
  if (status !== "submitted" && status !== "cancelled") {
    return Response.json({ error: "Choose to cancel or restore the order." }, { status: 400, headers: noStore });
  }
  const stage = dataStage(viewer);
  const order = id ? await getOrder(stage, id) : null;
  const saved = order ? await changeStatus(stage, order, status, body?.notifyCustomer === false, viewer.email) : null;
  if (!saved) {
    return Response.json({ error: "Unknown order." }, { status: 404, headers: noStore });
  }
  const email = saved.email;
  if (email) after(() => deliverStatusEmail(email));
  return Response.json({ ok: true, status }, { headers: noStore });
}
