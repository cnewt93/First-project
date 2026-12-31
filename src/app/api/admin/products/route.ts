import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { optionalText, parsePriceCents } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the product as JSON." }, { status: 400, headers: noStore });
  }
  const price = parsePriceCents(body.price);
  if (price === "invalid") {
    return Response.json({ error: "Enter a price such as 12.50, or leave it blank." }, { status: 400, headers: noStore });
  }

  const inserted = await sql<{ id: string | number }>(
    `insert into products (app_stage, name, sku, unit, description, price_cents)
     values ($1, $2, $3, $4, $5, $6)
     returning id`,
    [
      dataStage(viewer),
      optionalText(body.name, 200),
      optionalText(body.sku, 80),
      optionalText(body.unit, 40),
      optionalText(body.description, 2000),
      price,
    ],
  );
  return Response.json({ id: Number(inserted[0]?.id) }, { status: 201, headers: noStore });
}
