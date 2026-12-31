import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { InventoryProblem, recordMovement } from "@/lib/inventory";
import { parseMovement } from "@/lib/inventory-rules";

export const dynamic = "force-dynamic";

// Received stock, damaged or sample units, or a manual adjustment.
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const input = body ? parseMovement(body) : { error: "Send the movement as JSON." };
  if ("error" in input) {
    return Response.json({ error: input.error }, { status: 400, headers: noStore });
  }
  try {
    const saved = await recordMovement(dataStage(viewer), input, viewer.email);
    return Response.json({ ok: true, onHand: saved.onHand }, { headers: noStore });
  } catch (error) {
    if (!(error instanceof InventoryProblem)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
  }
}
