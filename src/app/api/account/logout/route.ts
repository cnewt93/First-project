import { noStore } from "@/lib/auth";
import { clearCustomerCookie, destroyCustomerSession } from "@/lib/customer-session";
import { rejectCrossSite } from "@/lib/same-site";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;

  await destroyCustomerSession(request.headers);
  return Response.json({ ok: true }, { headers: { ...noStore, "set-cookie": clearCustomerCookie() } });
}
