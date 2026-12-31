import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { coaWriteError, deleteCoa, parseCoaDetails, parseCoaId, updateCoa } from "@/lib/coas";

export const dynamic = "force-dynamic";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: noStore });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const id = parseCoaId((await context.params).id);
  if (!id) return fail("Unknown COA.", 404);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail("Send the COA details as JSON.", 400);
  const details = parseCoaDetails({
    coaDate: body.coaDate,
    lot: body.lot,
    laboratory: body.laboratory,
    visibility: body.visibility,
    accountIds: body.accountIds,
  });
  if (typeof details === "string") return fail(details, 400);

  const result = await updateCoa(dataStage(viewer), id, details);
  if (result.status !== "saved") {
    const { error, status } = coaWriteError(result);
    return fail(error, status);
  }
  return Response.json({ id }, { headers: noStore });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const id = parseCoaId((await context.params).id);
  if (!id || !(await deleteCoa(dataStage(viewer), id))) return fail("Unknown COA.", 404);
  return Response.json({ id }, { headers: noStore });
}
