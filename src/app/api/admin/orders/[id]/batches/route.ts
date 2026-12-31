import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { parseLineBatches } from "@/lib/batch-rules";
import { BatchProblem, batchHistory, saveLineBatches } from "@/lib/batches";
import { transaction } from "@/lib/db";
import { syncShippedMovements } from "@/lib/inventory";
import { getOrder } from "@/lib/orders";
import { parseId } from "@/lib/validate";
import { openOrder } from "../open-order";

export const dynamic = "force-dynamic";

// The edit history of the order's batches. A cancelled order keeps its history readable.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const stage = dataStage(viewer);
  const id = parseId((await context.params).id);
  if (!id || !(await getOrder(stage, id))) {
    return Response.json({ error: "Unknown order." }, { status: 404, headers: noStore });
  }
  return Response.json({ history: await batchHistory(stage, { orderId: id }) }, { headers: noStore });
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const stage = dataStage(viewer);
  const order = await openOrder(stage, (await context.params).id);
  if (order instanceof Response) return order;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const changes = parseLineBatches(body?.lines);
  if ("error" in changes) {
    return Response.json({ error: changes.error }, { status: 400, headers: noStore });
  }
  try {
    await transaction(async (query) => {
      await saveLineBatches(query, { stage, orderId: order.id, by: viewer.email, changes });
      await syncShippedMovements(query, stage, order.id, viewer.email);
    });
  } catch (error) {
    if (!(error instanceof BatchProblem)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
  }
  return Response.json({ ok: true }, { headers: noStore });
}
