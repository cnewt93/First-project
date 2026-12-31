import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { optionalText, parseId, parsePriceCents } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json({ error: "Unknown product." }, { status: 404, headers: noStore });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the product as JSON." }, { status: 400, headers: noStore });
  }
  const price = parsePriceCents(body.price);
  if (price === "invalid") {
    return Response.json({ error: "Enter a price such as 12.50, or leave it blank." }, { status: 400, headers: noStore });
  }

  const updated = await sql<{ id: string | number }>(
    `update products
     set name = $1, sku = $2, unit = $3, description = $4, price_cents = $5, updated_at = now()
     where id = $6 and app_stage = $7
     returning id`,
    [
      optionalText(body.name, 200),
      optionalText(body.sku, 80),
      optionalText(body.unit, 40),
      optionalText(body.description, 2000),
      price,
      id,
      dataStage(viewer),
    ],
  );
  if (!updated[0]) {
    return Response.json({ error: "Unknown product." }, { status: 404, headers: noStore });
  }
  return Response.json({ id }, { headers: noStore });
}
