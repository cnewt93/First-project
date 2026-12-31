import { getAccessAccount } from "./access";
import { noStore, type CustomerViewer } from "./auth";
import { siteViewer } from "./customer-session";
import { sql } from "./db";
import { getOrder, listOrdersSubmittedBy, type Order } from "./orders";
import { rejectCrossSite } from "./same-site";

export const HISTORY_LIMIT = 50;

// Account routes are for password customers only. A platform identity has no saved
// addresses or account page, so it is refused like a signed-out visitor.
export async function requireCustomer(request: Request): Promise<CustomerViewer | Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const crossSite = rejectCrossSite(request);
    if (crossSite) return crossSite;
  }
  const viewer = await siteViewer(request.headers);
  if (viewer?.kind !== "customer") {
    return Response.json({ error: "Log in to continue." }, { status: 401, headers: noStore });
  }
  return viewer;
}

export function notFound(): Response {
  return Response.json({ error: "Unknown order." }, { status: 404, headers: noStore });
}

export async function customerIsApproved(viewer: CustomerViewer): Promise<boolean> {
  return (await getAccessAccount(viewer.stage, viewer.sub))?.status === "approved";
}

export async function listCustomerOrders(viewer: CustomerViewer): Promise<Order[]> {
  return listOrdersSubmittedBy(viewer.stage, viewer.sub, HISTORY_LIMIT);
}

// Null unless the order belongs to this customer, so a guessed id looks like a missing one.
export async function getCustomerOrder(viewer: CustomerViewer, id: number): Promise<Order | null> {
  const owned = await sql(
    "select 1 from orders where app_stage = $1 and id = $2 and submitted_by = $3",
    [viewer.stage, id, viewer.sub],
  );
  return owned[0] ? getOrder(viewer.stage, id) : null;
}

export async function updateContact(
  viewer: CustomerViewer,
  contactName: string,
  contactPhone: string,
): Promise<boolean> {
  const rows = await sql(
    `update access_accounts
     set contact_name = $3, contact_phone = $4, updated_at = now()
     where app_stage = $1 and viewer_sub = $2
     returning id`,
    [viewer.stage, viewer.sub, contactName, contactPhone],
  );
  return Boolean(rows[0]);
}
