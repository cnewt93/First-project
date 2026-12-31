import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { applyShipStationCounts, InventoryProblem } from "@/lib/inventory";
import { QUANTITY_MAX } from "@/lib/inventory-rules";

export const dynamic = "force-dynamic";

const MAX_COUNTS = 2000;

// Writes "ShipStation sync" rows so each product's on hand equals the previewed ShipStation
// count. Only the ledger changes; nothing is sent to ShipStation.
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as { counts?: unknown } | null;
  const list = body?.counts;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_COUNTS) {
    return Response.json({ error: "Nothing to apply. Run the sync again." }, { status: 400, headers: noStore });
  }
  const counts: { productId: number; onHand: number }[] = [];
  const seen = new Set<number>();
  for (const entry of list as { productId?: unknown; onHand?: unknown }[]) {
    const { productId, onHand } = entry ?? {};
    if (typeof productId !== "number" || !Number.isSafeInteger(productId) || productId < 1 || seen.has(productId)) {
      return Response.json({ error: "The sync preview is out of date. Run it again." }, { status: 400, headers: noStore });
    }
    if (typeof onHand !== "number" || !Number.isInteger(onHand) || onHand < -QUANTITY_MAX || onHand > QUANTITY_MAX) {
      return Response.json({ error: "A ShipStation count is not a whole number." }, { status: 400, headers: noStore });
    }
    seen.add(productId);
    counts.push({ productId, onHand });
  }
  try {
    const saved = await applyShipStationCounts(dataStage(viewer), counts, viewer.email);
    return Response.json({ ok: true, written: saved.written }, { headers: noStore });
  } catch (error) {
    if (!(error instanceof InventoryProblem)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
  }
}
