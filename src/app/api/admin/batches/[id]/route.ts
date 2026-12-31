import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { parseColor } from "@/lib/batch-rules";
import { BatchProblem, batchHistory, saveBatchColor } from "@/lib/batches";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const id = parseId((await context.params).id);
  if (!id) return Response.json({ error: "Unknown batch." }, { status: 404, headers: noStore });
  return Response.json({ history: await batchHistory(dataStage(viewer), { batchId: id }) }, { headers: noStore });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const id = parseId((await context.params).id);
  if (!id) return Response.json({ error: "Unknown batch." }, { status: 404, headers: noStore });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || body.color === undefined || !(body.expected === null || typeof body.expected === "string")) {
    return Response.json({ error: "Send the new color and the color it replaces." }, { status: 400, headers: noStore });
  }
  const parsed = parseColor(body.color);
  if ("error" in parsed) {
    return Response.json({ error: parsed.error }, { status: 400, headers: noStore });
  }
  try {
    await saveBatchColor({
      stage: dataStage(viewer),
      batchId: id,
      by: viewer.email,
      color: parsed.color,
      expected: body.expected,
    });
  } catch (error) {
    if (!(error instanceof BatchProblem)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers: noStore });
  }
  return Response.json({ ok: true }, { headers: noStore });
}
