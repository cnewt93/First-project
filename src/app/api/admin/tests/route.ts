import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { getProduct } from "@/lib/catalog";
import { sql } from "@/lib/db";
import { optionalText, parseDate, parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the test as JSON." }, { status: 400, headers: noStore });
  }
  const productId = typeof body.productId === "number" ? body.productId : parseId(String(body.productId ?? ""));
  if (!productId) {
    return Response.json({ error: "Choose a product for this test." }, { status: 400, headers: noStore });
  }
  const testedOn = parseDate(body.testedOn);
  if (testedOn === "invalid") {
    return Response.json({ error: "Enter a test date as YYYY-MM-DD, or leave it blank." }, { status: 400, headers: noStore });
  }

  const stage = dataStage(viewer);
  const product = await getProduct(stage, productId);
  if (!product) {
    return Response.json({ error: "Unknown product." }, { status: 404, headers: noStore });
  }

  const inserted = await sql<{ id: string | number }>(
    `insert into product_tests (product_id, app_stage, name, laboratory, result, tested_on, notes)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning id`,
    [
      productId,
      stage,
      optionalText(body.name, 200),
      optionalText(body.laboratory, 200),
      optionalText(body.result, 500),
      testedOn,
      optionalText(body.notes, 2000),
    ],
  );
  return Response.json({ id: Number(inserted[0]?.id) }, { status: 201, headers: noStore });
}
