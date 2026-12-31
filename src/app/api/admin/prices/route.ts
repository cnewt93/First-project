import { dataStage, noStore, requireAdmin } from "@/lib/auth";
import { savePrices, type PriceChange } from "@/lib/prices";
import { parseId, parsePriceCents, PRICE_HELP } from "@/lib/validate";

export const dynamic = "force-dynamic";

const MAX_CHANGES = 1000;

function refuse(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status, headers: noStore });
}

function isExpectedCents(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

// Body: { viewerSub: string | null, changes: [{ productId, price, expectedCents }] }.
// A null viewerSub edits catalog prices. Everything is saved, or nothing is.
export async function PUT(request: Request) {
  const viewer = await requireAdmin(request);
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // An absent viewerSub must not read as "catalog": that would change the price for everyone.
  if (!body || !(body.viewerSub === null || (typeof body.viewerSub === "string" && body.viewerSub !== ""))) {
    return refuse(400, { error: "Choose catalog prices or a customer." });
  }
  if (!Array.isArray(body.changes) || body.changes.length === 0 || body.changes.length > MAX_CHANGES) {
    return refuse(400, { error: `Send between 1 and ${MAX_CHANGES} price changes.` });
  }

  const changes: PriceChange[] = [];
  const errors: { productId: number; error: string }[] = [];
  const seen = new Set<number>();
  for (const raw of body.changes as unknown[]) {
    const change = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const productId = typeof change.productId === "number" ? parseId(String(change.productId)) : null;
    if (productId === null || seen.has(productId) || !isExpectedCents(change.expectedCents)) {
      return refuse(400, { error: "Each change needs one product and the price it replaces." });
    }
    seen.add(productId);
    const priceCents = typeof change.price === "string" ? parsePriceCents(change.price) : "invalid";
    if (priceCents === "invalid") {
      errors.push({ productId, error: PRICE_HELP });
    } else {
      changes.push({ productId, priceCents, expectedCents: change.expectedCents });
    }
  }
  if (errors.length > 0) {
    return refuse(400, { error: "Some prices are not valid. Nothing was saved.", errors });
  }

  const result = await savePrices({ stage: dataStage(viewer), viewerSub: body.viewerSub, changes });
  if (result.status === "unknown-account") {
    return refuse(404, { error: "That customer is no longer approved. Nothing was saved." });
  }
  if (result.status === "unknown-products") {
    return refuse(404, {
      error: "Some products no longer exist. Nothing was saved.",
      errors: result.productIds.map((productId) => ({ productId, error: "This product no longer exists." })),
    });
  }
  if (result.status === "conflict") {
    return refuse(409, {
      error: "Some prices changed after you loaded them. Nothing was saved.",
      conflicts: result.conflicts,
    });
  }
  return Response.json({ saved: changes.length }, { headers: noStore });
}
