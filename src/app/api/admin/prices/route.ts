import { getAccessAccount } from "@/lib/access";
import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { getProduct } from "@/lib/catalog";
import { saveCustomerPrice } from "@/lib/prices";
import { clip, parseId, parsePriceCents } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the custom price as JSON." }, { status: 400, headers: noStore });
  }

  const stage = dataStage(viewer);
  const viewerSub = clip(body.viewerSub, 200);
  const productId = typeof body.productId === "number" ? body.productId : Number(body.productId);
  const price = parsePriceCents(body.price);
  if (!viewerSub || !Number.isSafeInteger(productId) || parseId(String(productId)) === null) {
    return Response.json({ error: "Choose an account and a product." }, { status: 400, headers: noStore });
  }
  if (price === "invalid") {
    return Response.json({ error: "Enter a price such as 12.50, or leave it blank to use the catalog price." }, { status: 400, headers: noStore });
  }

  const account = await getAccessAccount(stage, viewerSub);
  if (!account) {
    return Response.json({ error: "That account was not found." }, { status: 404, headers: noStore });
  }
  const product = await getProduct(stage, productId);
  if (!product) {
    return Response.json({ error: "That product was not found." }, { status: 404, headers: noStore });
  }

  await saveCustomerPrice({ stage, viewerSub, productId, priceCents: price });
  return Response.json({ ok: true }, { headers: noStore });
}
