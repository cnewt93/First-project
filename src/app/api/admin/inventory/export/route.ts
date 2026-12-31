import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { allMovements } from "@/lib/inventory";
import { ledgerCsv } from "@/lib/inventory-rules";
import { chicagoDate } from "@/lib/order-status";
import { parseId } from "@/lib/validate";

export const dynamic = "force-dynamic";

// Every movement as CSV, oldest first. ?product=<id> limits it to one product.
export async function GET(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const raw = new URL(request.url).searchParams.get("product");
  const productId = raw ? parseId(raw) : null;
  if (raw && !productId) {
    return Response.json({ error: "That product was not found." }, { status: 404, headers: noStore });
  }
  const csv = ledgerCsv(await allMovements(dataStage(viewer), productId));
  const name = `inventory-ledger-${productId ? `product-${productId}-` : ""}${chicagoDate(new Date())}.csv`;
  return new Response(csv, {
    headers: {
      ...noStore,
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
}
