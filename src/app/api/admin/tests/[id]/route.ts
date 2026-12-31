import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { optionalText, parseDate, parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json({ error: "Unknown test." }, { status: 404, headers: noStore });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the test as JSON." }, { status: 400, headers: noStore });
  }
  const testedOn = parseDate(body.testedOn);
  if (testedOn === "invalid") {
    return Response.json({ error: "Enter a test date as YYYY-MM-DD, or leave it blank." }, { status: 400, headers: noStore });
  }

  const updated = await sql<{ id: string | number }>(
    `update product_tests
     set name = $1, laboratory = $2, result = $3, tested_on = $4, notes = $5, updated_at = now()
     where id = $6 and app_stage = $7
     returning id`,
    [
      optionalText(body.name, 200),
      optionalText(body.laboratory, 200),
      optionalText(body.result, 500),
      testedOn,
      optionalText(body.notes, 2000),
      id,
      dataStage(viewer),
    ],
  );
  if (!updated[0]) {
    return Response.json({ error: "Unknown test." }, { status: 404, headers: noStore });
  }
  return Response.json({ id }, { headers: noStore });
}
