import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { InventoryProblem, recordCount } from "@/lib/inventory";
import { parseNote, parseWhole, QUANTITY_MAX } from "@/lib/inventory-rules";

export const dynamic = "force-dynamic";

// A physical count. Writes one adjustment equal to the difference from the ledger.
export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const productId = body?.productId;
  if (typeof productId !== "number" || !Number.isSafeInteger(productId) || productId < 1) {
    return Response.json({ error: "Choose a product." }, { status: 400, headers: noStore });
  }
  const counted = parseWhole(body?.counted, "counted quantity", { min: 0, max: QUANTITY_MAX });
  if (typeof counted !== "number") {
    return Response.json({ error: counted.error }, { status: 400, headers: noStore });
  }
  const note = parseNote(body?.note);
  if ("error" in note) {
    return Response.json({ error: note.error }, { status: 400, headers: noStore });
  }
  try {
    const saved = await recordCount(dataStage(viewer), { productId, counted, note: note.note }, viewer.email);
    return Response.json({ ok: true, ...saved }, { headers: noStore });
  } catch (error) {
    if (!(error instanceof InventoryProblem)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
  }
}
