import { requireCatalogAccess } from "@/lib/access";
import { shipToLines } from "@/lib/address-format";
import { getAddress, SHIP_TO_COLUMNS, shipToValues, type SavedAddress } from "@/lib/addresses";
import { dataStage, noStore } from "@/lib/auth";
import { requireSiteViewer } from "@/lib/customer-session";
import { listProductsForViewer } from "@/lib/prices";
import { saveCustomer } from "@/lib/customers";
import { sql } from "@/lib/db";
import { sendOrderReviewEmail } from "@/lib/mail";
import { getOrder, orderTotalCents } from "@/lib/orders";
import { getPaymentMethods } from "@/lib/payment";
import { optionalEmail, optionalText, parseId, parseQuantity, requiredText } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await requireSiteViewer(request);
  if (viewer instanceof Response) return viewer;
  const denied = await requireCatalogAccess(viewer);
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Send the order as JSON." }, { status: 400, headers: noStore });
  }

  const company = requiredText(body.company, 200);
  const contactName = requiredText(body.contactName, 200);
  const contactEmail = optionalEmail(body.contactEmail);
  const contactPhone = optionalText(body.contactPhone, 40);
  const notes = optionalText(body.notes, 2000);
  if (!company || !contactName) {
    return Response.json({ error: "Company and contact are required." }, { status: 400, headers: noStore });
  }
  if (contactEmail === "invalid") {
    return Response.json({ error: "Enter a valid email, or leave it blank." }, { status: 400, headers: noStore });
  }

  const rawLines = Array.isArray(body.lines) ? body.lines : [];
  if (rawLines.length === 0 || rawLines.length > 100) {
    return Response.json({ error: "Add at least one quantity from the catalog." }, { status: 400, headers: noStore });
  }

  const stage = dataStage(viewer);
  // Hidden products are not in this list, so an order for one is refused below.
  const products = await listProductsForViewer(viewer, stage);
  const byId = new Map(products.map((product) => [product.id, product]));
  const lines: { productId: number; quantity: number }[] = [];
  for (const raw of rawLines) {
    if (!raw || typeof raw !== "object") {
      return Response.json({ error: "Each line needs a product and quantity." }, { status: 400, headers: noStore });
    }
    const line = raw as { productId?: unknown; quantity?: unknown };
    const productId = typeof line.productId === "number" ? line.productId : Number(line.productId);
    const quantity = parseQuantity(line.quantity);
    if (!Number.isSafeInteger(productId) || !byId.has(productId) || quantity === null) {
      return Response.json(
        { error: "Each line needs a catalog product and a whole quantity. Reload the catalog if a product is no longer listed." },
        { status: 400, headers: noStore },
      );
    }
    lines.push({ productId, quantity });
  }

  // A password customer ships to one of their saved addresses. Its copy is written with the
  // order, so later edits or deletes of the saved address leave this order as placed.
  let shipTo: SavedAddress | null = null;
  if (viewer.kind === "customer") {
    const addressId = parseId(String(body.shipToAddressId ?? ""));
    shipTo = addressId ? await getAddress(stage, viewer.sub, addressId) : null;
    if (!shipTo) {
      return Response.json({ error: "Choose a shipping address, or add one." }, { status: 400, headers: noStore });
    }
  }

  const inserted = await sql<{ id: string | number }>(
    `with placed as (
       insert into orders (app_stage, company, contact_name, contact_email, contact_phone, notes, submitted_by)
       values ($1, $2, $3, $4, $5, $6, $7)
       returning id
     ), ship_to as (
       insert into order_ship_to (order_id, ${SHIP_TO_COLUMNS})
       select id, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19 from placed where $8::boolean
     )
     select id from placed`,
    [
      stage,
      company,
      contactName,
      contactEmail,
      contactPhone,
      notes,
      viewer.sub,
      shipTo !== null,
      ...(shipTo ? shipToValues(shipTo) : Array(11).fill(null)),
    ],
  );
  const orderId = Number(inserted[0]?.id);
  for (const line of lines) {
    const product = byId.get(line.productId)!;
    await sql(
      `insert into order_lines (order_id, product_id, product_name, sku, unit, quantity, unit_price_cents)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [orderId, product.id, product.name, product.sku, product.unit, line.quantity, product.price_cents],
    );
  }

  await saveCustomer({
    stage,
    viewerSub: viewer.sub,
    company,
    contactName,
    contactEmail,
    contactPhone,
  });

  const placed = await getOrder(stage, orderId);
  const paymentMethods = await getPaymentMethods(stage, placed ? orderTotalCents(placed) : null);
  if (stage === "production") {
    await sendOrderReviewEmail({
      id: orderId,
      company,
      contactName,
      contactEmail,
      contactPhone,
      notes,
      shipTo: shipTo ? [...shipToLines(shipTo), shipTo.delivery_notes ?? ""].filter(Boolean) : [],
      lines: lines.map((line) => {
        const product = byId.get(line.productId)!;
        return {
          quantity: line.quantity,
          name: product.name,
          sku: product.sku,
          unitPriceCents: product.price_cents,
        };
      }),
    });
  }
  return Response.json({ id: orderId, paymentMethods }, { status: 201, headers: noStore });
}
