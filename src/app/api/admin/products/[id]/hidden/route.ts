import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { setProductHidden } from "@/lib/catalog";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const id = parseId((await context.params).id);
  if (!id) {
    return Response.json({ error: "Unknown product." }, { status: 404, headers: noStore });
  }
  const body = (await request.json().catch(() => null)) as { hidden?: unknown } | null;
  if (typeof body?.hidden !== "boolean") {
    return Response.json({ error: "Send hidden as true or false." }, { status: 400, headers: noStore });
  }
  if (!(await setProductHidden(dataStage(viewer), id, body.hidden))) {
    return Response.json({ error: "Unknown product." }, { status: 404, headers: noStore });
  }
  return Response.json({ id, hidden: body.hidden }, { headers: noStore });
}
