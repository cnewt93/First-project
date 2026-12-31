import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { productHistory } from "@/lib/inventory";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

// The product's newest 200 movements. The CSV export has all of them.
export async function GET(request: Request, context: { params: Promise<{ productId: string }> }) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const productId = parseId((await context.params).productId);
  if (!productId) {
    return Response.json({ error: "That product was not found." }, { status: 404, headers: noStore });
  }
  return Response.json({ history: await productHistory(dataStage(viewer), productId) }, { headers: noStore });
}
