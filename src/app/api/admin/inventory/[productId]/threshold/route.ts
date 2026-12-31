import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { setThreshold } from "@/lib/inventory";
import { parseWhole, QUANTITY_MAX } from "@/lib/inventory-rules";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

// The low-stock threshold. Null or an empty value clears it.
export async function PUT(request: Request, context: { params: Promise<{ productId: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const productId = parseId((await context.params).productId);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const raw = body?.threshold;
  let threshold: number | null = null;
  if (raw !== null && raw !== undefined && raw !== "") {
    const parsed = parseWhole(raw, "low-stock threshold", { min: 0, max: QUANTITY_MAX });
    if (typeof parsed !== "number") {
      return Response.json({ error: parsed.error }, { status: 400, headers: noStore });
    }
    threshold = parsed;
  }
  if (!productId || !(await setThreshold(dataStage(viewer), productId, threshold))) {
    return Response.json({ error: "That product was not found." }, { status: 404, headers: noStore });
  }
  return Response.json({ ok: true, threshold }, { headers: noStore });
}
